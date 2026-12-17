import 'dart:convert';

import 'package:drift/drift.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import 'database.dart';

final dbProvider = Provider<MessDatabase>((ref) {
  final db = MessDatabase();
  ref.onDispose(db.close);
  return db;
});

const _uuid = Uuid();

String newId() => _uuid.v4();

String nowIso() => DateTime.now().toUtc().toIso8601String();

String todayStr() {
  final n = DateTime.now();
  final m = n.month.toString().padLeft(2, '0');
  final d = n.day.toString().padLeft(2, '0');
  return '${n.year}-$m-$d';
}

/// Normalize a Dart value for raw SQL binds.
Object? norm(Object? v) {
  if (v is bool) return v ? 1 : 0;
  if (v is num) return v;
  if (v == null) return null;
  return v.toString();
}

class Db {
  Db(this.db);
  final MessDatabase db;

  // -- generic reads -------------------------------------------------------

  Future<List<Map<String, Object?>>> all(
    String table, {
    String? orderBy,
    int? limit,
  }) async {
    final sql = StringBuffer('SELECT * FROM $table');
    if (orderBy != null) sql.write(' ORDER BY $orderBy');
    if (limit != null) sql.write(' LIMIT $limit');
    final rows = await db
        .customSelect(sql.toString())
        .get();
    return rows.map((r) => Map<String, Object?>.from(r.data)).toList();
  }

  Stream<List<Map<String, Object?>>> watch(
    String table, {
    String? orderBy,
    String? where,
    List<Object?>? vars,
  }) {
    final sql = StringBuffer('SELECT * FROM $table');
    if (where != null) sql.write(' WHERE $where');
    if (orderBy != null) sql.write(' ORDER BY $orderBy');
    return db
        .customSelect(sql.toString(), variables: _vars(vars))
        .watch()
        .map((rows) => rows.map((r) => Map<String, Object?>.from(r.data)).toList());
  }

  Future<Map<String, Object?>?> byId(String table, String id) async {
    final rows = await db
        .customSelect(
          'SELECT * FROM $table WHERE id = ?',
          variables: [Variable.withString(id)],
        )
        .get();
    return rows.isEmpty ? null : Map<String, Object?>.from(rows.first.data);
  }

  Future<List<Map<String, Object?>>> query(
    String sql, [
    List<Object?>? args,
  ]) async {
    final rows = await db
        .customSelect(sql, variables: _vars(args))
        .get();
    return rows.map((r) => Map<String, Object?>.from(r.data)).toList();
  }

  Stream<List<Map<String, Object?>>> watchSql(
    String sql, [
    List<Object?>? args,
  ]) {
    return db
        .customSelect(sql, variables: _vars(args))
        .watch()
        .map((rows) => rows.map((r) => Map<String, Object?>.from(r.data)).toList());
  }

  Future<double> scalarNum(String sql, [List<Object?>? args]) async {
    final rows = await db
        .customSelect(sql, variables: _vars(args))
        .get();
    if (rows.isEmpty) return 0;
    final v = rows.first.data.values.first;
    return (v as num?)?.toDouble() ?? 0;
  }

  // -- generic writes ------------------------------------------------------

  /// INSERT OR REPLACE a row given as snake_case column -> value map.
  /// Keys that are not real columns (e.g. computed fields in API payloads)
  /// are silently dropped.
  Future<void> upsert(String table, Map<String, Object?> row) async {
    if (row.isEmpty) return;
    final known = await _columns(table);
    final Map<String, Object?> filtered;
    if (known == null) {
      filtered = row;
    } else {
      filtered = <String, Object?>{
        for (final e in row.entries)
          if (known.contains(e.key)) e.key: e.value,
      };
    }
    if (filtered.isEmpty) return;
    final names = filtered.keys.toList();
    final placeholders = List.filled(names.length, '?').join(', ');
    await db.customStatement(
      'INSERT OR REPLACE INTO $table (${names.join(', ')}) '
      'VALUES ($placeholders)',
      [for (final c in names) norm(filtered[c])],
    );
  }

  final Map<String, Set<String>> _colCache = {};

  /// Returns the column names for [table], or null if introspection failed
  /// (in which case upsert skips filtering).
  Future<Set<String>?> _columns(String table) async {
    final cached = _colCache[table];
    if (cached != null) return cached;
    try {
      final info = await db.customSelect('PRAGMA table_info($table)').get();
      final cols = <String>{
        for (final r in info) (r.data['name'] as String?) ?? '',
      }..remove('');
      _colCache[table] = cols;
      return cols;
    } catch (_) {
      return null;
    }
  }

  Future<void> upsertRows(String table, List<Map<String, Object?>> rows) async {
    for (final r in rows) {
      await upsert(table, r);
    }
  }

  Future<void> execute(String sql, [List<Object?>? args]) {
    return db.customStatement(sql, [for (final a in args ?? const []) norm(a)]);
  }

  Future<void> deleteWhere(String table, String where,
      [List<Object?>? args]) {
    return db.customStatement(
      'DELETE FROM $table WHERE $where',
      [for (final a in args ?? const []) norm(a)],
    );
  }

  // -- sync queue ----------------------------------------------------------

  Future<void> enqueue(String op, Map<String, dynamic> payload) async {
    await upsert('sync_queue', {
      'key': _uuid.v4(),
      'op': op,
      'payload': jsonEncode(payload),
      'status': 'pending',
      'attempts': 0,
      'created_at': nowIso(),
    });
  }

  Future<int> pendingCount() async {
    return (await scalarNum(
            'SELECT COUNT(*) FROM sync_queue WHERE status = ?', ['pending']))
        .toInt();
  }

  // -- local stock math ----------------------------------------------------

  /// Apply a signed stock movement locally: update balances + write a
  /// stock_movements ledger row. `cost` is used for weighted avg cost on
  /// incoming positive movements.
  Future<void> applyMovement({
    required String itemId,
    required double qty, // signed
    String? warehouseId,
    double? unitCost,
    required String type,
    String? refType,
    String? refId,
    String? note,
  }) async {
    final wh = warehouseId ?? '';
    final rows = await query(
      'SELECT * FROM stock_balances WHERE item_id = ? AND warehouse_id = ?',
      [itemId, wh],
    );
    double oldQty = 0;
    double oldAvg = 0;
    if (rows.isNotEmpty) {
      oldQty = (rows.first['qty'] as num?)?.toDouble() ?? 0;
      oldAvg = (rows.first['avg_cost'] as num?)?.toDouble() ?? 0;
    }
    final newQty = oldQty + qty;
    double newAvg = oldAvg;
    if (qty > 0 && unitCost != null && unitCost > 0) {
      final denom = oldQty + qty;
      newAvg = denom > 0
          ? (oldQty * oldAvg + qty * unitCost) / denom
          : unitCost;
    }
    await upsert('stock_balances', {
      'item_id': itemId,
      'warehouse_id': wh,
      'qty': newQty < 0 ? 0 : newQty,
      'avg_cost': newAvg,
      'updated_at': nowIso(),
    });
    await upsert('stock_movements', {
      'id': _uuid.v4(),
      'item_id': itemId,
      'warehouse_id': warehouseId,
      'type': type,
      'qty': qty,
      'unit_cost': unitCost,
      'ref_type': refType,
      'ref_id': refId,
      'note': note,
      'created_at': nowIso(),
    });
  }

  /// Current total qty for an item across all warehouses.
  Future<double> itemQty(String itemId) {
    return scalarNum(
      'SELECT COALESCE(SUM(qty),0) FROM stock_balances WHERE item_id = ?',
      [itemId],
    );
  }

  static List<Variable> _vars(List<Object?>? args) {
    if (args == null) return const [];
    return [
      for (final a in args)
        a == null
            ? Variable.withString(null)
            : a is bool
                ? Variable.withInt(a ? 1 : 0)
                : a is int
                    ? Variable.withInt(a)
                    : a is double
                        ? Variable.withReal(a)
                        : Variable.withString(a.toString()),
    ];
  }
}

final dbHelperProvider = Provider<Db>((ref) => Db(ref.watch(dbProvider)));
