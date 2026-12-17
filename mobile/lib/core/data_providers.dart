import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/local/db_helpers.dart';

/// Items joined with stock aggregates (qty, avg_cost, stock_value,
/// unit_code, category_name) — the mobile equivalent of GET /api/items.
final itemsProvider = StreamProvider<List<Map<String, Object?>>>((ref) {
  final db = ref.watch(dbHelperProvider);
  return db.watchSql('''
    SELECT i.*,
      (SELECT c.name FROM categories c WHERE c.id = i.category_id)
        AS category_name,
      (SELECT u.code FROM units u WHERE u.id = i.unit_id) AS unit_code,
      COALESCE((SELECT SUM(b.qty) FROM stock_balances b
        WHERE b.item_id = i.id), 0) AS qty,
      COALESCE((SELECT CASE WHEN SUM(b.qty) > 0
        THEN SUM(b.qty * b.avg_cost) / SUM(b.qty) ELSE 0 END
        FROM stock_balances b WHERE b.item_id = i.id), 0) AS avg_cost,
      COALESCE((SELECT SUM(b.qty * b.avg_cost) FROM stock_balances b
        WHERE b.item_id = i.id), 0) AS stock_value
    FROM items i
    WHERE i.is_active = 1
    ORDER BY i.name
  ''');
});

final categoriesProvider = StreamProvider<List<Map<String, Object?>>>((ref) {
  return ref.watch(dbHelperProvider).watch('categories', orderBy: 'type, name');
});

final unitsProvider = StreamProvider<List<Map<String, Object?>>>((ref) {
  return ref.watch(dbHelperProvider).watch('units', orderBy: 'name');
});

final warehousesProvider = StreamProvider<List<Map<String, Object?>>>((ref) {
  return ref.watch(dbHelperProvider).watch('warehouses', orderBy: 'name');
});

final suppliersProvider = StreamProvider<List<Map<String, Object?>>>((ref) {
  return ref.watch(dbHelperProvider).watch('suppliers', orderBy: 'name');
});

/// Items at or below min stock. status: 'out' when qty <= 0 else 'low'.
final lowStockProvider = Provider<AsyncValue<List<Map<String, Object?>>>>((ref) {
  return ref.watch(itemsProvider).whenData((items) {
    return [
      for (final i in items)
        if (((i['qty'] as num?)?.toDouble() ?? 0) <=
            ((i['min_stock'] as num?)?.toDouble() ?? 0))
          {
            ...i,
            'stock_status': ((i['qty'] as num?)?.toDouble() ?? 0) <= 0
                ? 'out'
                : 'low',
          },
    ];
  });
});

final stockValueProvider = Provider<AsyncValue<double>>((ref) {
  return ref.watch(itemsProvider).whenData((items) {
    return items.fold<double>(
      0,
      (s, i) => s + ((i['stock_value'] as num?)?.toDouble() ?? 0),
    );
  });
});

final pendingPaymentsProvider = StreamProvider<double>((ref) {
  final db = ref.watch(dbHelperProvider);
  return db
      .watchSql(
        'SELECT COALESCE(SUM(total - amount_paid),0) AS v FROM purchases '
        "WHERE status != 'cancelled'",
      )
      .map((rows) => (rows.isEmpty
              ? 0
              : (rows.first['v'] as num?)?.toDouble() ?? 0));
});
