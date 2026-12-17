import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';

class ItemDetailScreen extends ConsumerWidget {
  const ItemDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final itemAsync = ref.watch(itemsProvider);
    final matches = itemAsync.value
        ?.where((i) => i['id'] == id)
        .toList();
    final item =
        (matches == null || matches.isEmpty) ? null : matches.first;

    return AppScaffold(
      title: item?['name'] as String? ?? 'Item',
      actions: [
        IconButton(
          icon: const Icon(Icons.edit_outlined),
          onPressed: () => context.push('/items/new', extra: item),
        ),
      ],
      body: item == null
          ? const EmptyState(message: 'Item not found')
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _header(item),
                const SizedBox(height: 16),
                // Action buttons
                Row(
                  children: [
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => _receive(context, ref, item),
                        icon: const Icon(Icons.move_to_inbox),
                        label: const Text('Receive'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: Colors.orange.shade700,
                        ),
                        onPressed: () => _issue(context, ref, item),
                        icon: const Icon(Icons.outbox),
                        label: const Text('Issue'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: FilledButton.icon(
                        style: FilledButton.styleFrom(
                          backgroundColor: AppTheme.outStock,
                        ),
                        onPressed: () => _wastage(context, ref, item),
                        icon: const Icon(Icons.delete_sweep),
                        label: const Text('Waste'),
                      ),
                    ),
                  ],
                ),
                const SectionTitle('Balances'),
                _Balances(db: db, itemId: id),
                const SectionTitle('Movement ledger'),
                _Movements(db: db, itemId: id),
              ],
            ),
    );
  }

  Widget _header(Map<String, Object?> item) {
    final qty = (item['qty'] as num?)?.toDouble() ?? 0;
    final min = (item['min_stock'] as num?)?.toDouble() ?? 0;
    final low = qty <= min;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${item['name'] ?? ''}',
                    style: const TextStyle(
                        fontSize: 20, fontWeight: FontWeight.bold),
                  ),
                ),
                if (low)
                  Container(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: qty <= 0
                          ? AppTheme.outStock
                          : AppTheme.lowStock,
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      qty <= 0 ? 'OUT' : 'LOW',
                      style: const TextStyle(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight: FontWeight.bold),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'In stock: ${Fmt.qty(qty)} ${item['unit_code'] ?? ''}  ·  '
              'Avg cost: ${Fmt.money((item['avg_cost'] as num?)?.toDouble())}  ·  '
              'Value: ${Fmt.money((item['stock_value'] as num?)?.toDouble())}',
              style: TextStyle(color: Colors.grey.shade700),
            ),
            if ((item['storage_location'] as String?)?.isNotEmpty == true)
              Text('Location: ${item['storage_location']}',
                  style: TextStyle(color: Colors.grey.shade700)),
          ],
        ),
      ),
    );
  }

  // -- actions --------------------------------------------------------------

  Future<void> _receive(
      BuildContext context, WidgetRef ref, Map<String, Object?> item) async {
    final qty = await _askQty(context, title: 'Receive ${item['name']}');
    if (qty == null || qty <= 0) return;
    final cost = await _askCost(context);
    // A quick receive is recorded as a supplier-less purchase so it syncs.
    await ref.read(repoProvider).createPurchase({
      'purchase_date': DateTime.now().toIso8601String().substring(0, 10),
      'notes': 'Quick receive — ${item['name']}',
      'items': [
        {'item_id': id, 'qty': qty, 'unit_price': cost ?? 0},
      ],
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Stock received')));
    }
  }

  Future<void> _issue(
      BuildContext context, WidgetRef ref, Map<String, Object?> item) async {
    final qty = await _askQty(context, title: 'Issue ${item['name']}');
    if (qty == null || qty <= 0) return;
    await ref.read(repoProvider).createIssue({
      'purpose': 'manual',
      'issued_at': DateTime.now().toIso8601String(),
      'items': [
        {'item_id': id, 'qty': qty},
      ],
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Stock issued')));
    }
  }

  Future<void> _wastage(
      BuildContext context, WidgetRef ref, Map<String, Object?> item) async {
    final qty = await _askQty(context, title: 'Wastage ${item['name']}');
    if (qty == null || qty <= 0) return;
    await ref.read(repoProvider).createWastage({
      'item_id': id,
      'qty': qty,
      'wastage_date': DateTime.now().toIso8601String().substring(0, 10),
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Wastage recorded')));
    }
  }

  Future<double?> _askQty(BuildContext context, {required String title}) async {
    final ctrl = TextEditingController();
    final result = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: TextField(
          controller: ctrl,
          keyboardType:
              const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
          ],
          autofocus: true,
          decoration: const InputDecoration(labelText: 'Quantity'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(ctx, double.tryParse(ctrl.text) ?? 0),
            child: const Text('OK'),
          ),
        ],
      ),
    );
    return result;
  }

  Future<double?> _askCost(BuildContext context) async {
    final ctrl = TextEditingController();
    final result = await showDialog<double>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Unit cost (Rs.)'),
        content: TextField(
          controller: ctrl,
          keyboardType:
              const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
          ],
          decoration: const InputDecoration(labelText: '0 = use avg cost'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, null),
            child: const Text('Skip'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(ctx, double.tryParse(ctrl.text)),
            child: const Text('OK'),
          ),
        ],
      ),
    );
    return result;
  }
}

class _Balances extends ConsumerWidget {
  const _Balances({required this.db, required this.itemId});
  final Db db;
  final String itemId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watchSql(
        'SELECT b.*, w.name AS warehouse_name FROM stock_balances b '
        'LEFT JOIN warehouses w ON w.id = b.warehouse_id '
        'WHERE b.item_id = ? AND b.qty != 0 ORDER BY b.qty DESC',
        [itemId],
      ),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        if (rows.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('No stock'),
          );
        }
        return Card(
          child: Column(
            children: [
              for (final r in rows)
                ListTile(
                  dense: true,
                  title: Text(r['warehouse_name'] as String? ?? 'Main store'),
                  trailing: Text(
                    '${Fmt.qty(r['qty'] as num?)}  ·  '
                    '${Fmt.money((r['qty'] as num?)?.toDouble() != null ?
                        ((r['qty'] as num).toDouble() *
                            ((r['avg_cost'] as num?)?.toDouble() ?? 0))
                        : 0)}',
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

class _Movements extends ConsumerWidget {
  const _Movements({required this.db, required this.itemId});
  final Db db;
  final String itemId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch(
        'stock_movements',
        where: 'item_id = ?',
        vars: [itemId],
        orderBy: 'created_at DESC',
      ),
      builder: (context, snap) {
        final rows = (snap.data ?? const []).take(30).toList();
        if (rows.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('No movements yet'),
          );
        }
        return Card(
          child: Column(
            children: [
              for (final m in rows)
                ListTile(
                  dense: true,
                  leading: Icon(
                    ((m['qty'] as num?) ?? 0) >= 0
                        ? Icons.south_east
                        : Icons.north_east,
                    color: ((m['qty'] as num?) ?? 0) >= 0
                        ? AppTheme.primary
                        : AppTheme.outStock,
                  ),
                  title: Text('${m['type'] ?? ''}'),
                  subtitle: Text(Fmt.dateTime(m['created_at'] as String?)),
                  trailing: Text(
                    Fmt.qty((m['qty'] as num?)?.toDouble()),
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
