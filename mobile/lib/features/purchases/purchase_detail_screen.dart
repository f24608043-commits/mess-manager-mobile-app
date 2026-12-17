import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';

class PurchaseDetailScreen extends ConsumerWidget {
  const PurchaseDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final suppliers = ref.watch(suppliersProvider).value ?? const [];
    final items = ref.watch(itemsProvider).value ?? const [];

    String nameOf(List<Map<String, Object?>> list, String? id) {
      for (final r in list) {
        if (r['id'] == id) return '${r['name'] ?? ''}';
      }
      return '—';
    }

    return AppScaffold(
      title: 'Purchase',
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('purchases', where: 'id = ?', vars: [id]),
        builder: (context, snap) {
          final p = snap.data?.isNotEmpty == true ? snap.data!.first : null;
          if (p == null) {
            return const EmptyState(message: 'Purchase not found');
          }
          final total = (p['total'] as num?)?.toDouble() ?? 0;
          final paid = (p['amount_paid'] as num?)?.toDouble() ?? 0;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(nameOf(suppliers, p['supplier_id'] as String?),
                          style: const TextStyle(
                              fontSize: 18, fontWeight: FontWeight.bold)),
                      const SizedBox(height: 6),
                      Text(
                        'Invoice: ${p['invoice_no'] ?? '—'} · '
                        '${Fmt.date(p['purchase_date'] as String?)}',
                        style: TextStyle(color: Colors.grey.shade700),
                      ),
                      if ((p['notes'] as String?)?.isNotEmpty == true)
                        Text('${p['notes']}',
                            style: TextStyle(color: Colors.grey.shade700)),
                      const Divider(height: 24),
                      _row('Items total', total),
                      _row('Transport',
                          (p['transport'] as num?)?.toDouble() ?? 0),
                      _row('Discount',
                          -((p['discount'] as num?)?.toDouble() ?? 0)),
                      _row('Total', total, bold: true),
                      _row('Paid', paid),
                      _row('Due', total - paid,
                          bold: true,
                          color: total - paid > 0.01
                              ? AppTheme.outStock
                              : AppTheme.primary),
                    ],
                  ),
                ),
              ),
              const SectionTitle('Items'),
              _PurchaseItems(db: db, purchaseId: id, nameOf: nameOf),
              const SectionTitle('Payments'),
              _Payments(db: db, purchaseId: id, supplierId: p['supplier_id'] as String?),
              if (total - paid > 0.01 && p['supplier_id'] != null)
                Padding(
                  padding: const EdgeInsets.only(top: 16),
                  child: FilledButton.icon(
                    onPressed: () => _recordPayment(context, ref, p),
                    icon: const Icon(Icons.payments),
                    label: const Text('Record payment'),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }

  Widget _row(String label, double v,
      {bool bold = false, Color? color}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: TextStyle(
                  fontWeight: bold ? FontWeight.bold : FontWeight.normal)),
          Text(
            Fmt.money(v),
            style: TextStyle(
              fontWeight: bold ? FontWeight.bold : FontWeight.normal,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _recordPayment(
      BuildContext context, WidgetRef ref, Map<String, Object?> p) async {
    final total = (p['total'] as num?)?.toDouble() ?? 0;
    final paid = (p['amount_paid'] as num?)?.toDouble() ?? 0;
    final ctrl = TextEditingController(
        text: (total - paid).toStringAsFixed(0));
    String method = 'cash';
    final saved = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('Record payment'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: ctrl,
                keyboardType:
                    const TextInputType.numberWithOptions(decimal: true),
                inputFormatters: [
                  FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                ],
                decoration: const InputDecoration(labelText: 'Amount (Rs.)'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                value: method,
                decoration: const InputDecoration(labelText: 'Method'),
                items: const [
                  DropdownMenuItem(value: 'cash', child: Text('Cash')),
                  DropdownMenuItem(value: 'bank', child: Text('Bank')),
                ],
                onChanged: (v) => setD(() => method = v ?? 'cash'),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
    if (saved != true) return;
    final amount = double.tryParse(ctrl.text) ?? 0;
    if (amount <= 0) return;
    await ref.read(repoProvider).recordPayment({
      'supplier_id': p['supplier_id'],
      'purchase_id': id,
      'amount': amount,
      'method': method,
      'paid_at': DateTime.now().toIso8601String(),
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Payment recorded')));
    }
  }
}

class _PurchaseItems extends ConsumerWidget {
  const _PurchaseItems({
    required this.db,
    required this.purchaseId,
    required this.nameOf,
  });

  final Db db;
  final String purchaseId;
  final String Function(List<Map<String, Object?>>, String?) nameOf;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref.watch(itemsProvider).value ?? const [];
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch('purchase_items',
          where: 'purchase_id = ?', vars: [purchaseId]),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        if (rows.isEmpty) return const SizedBox.shrink();
        return Card(
          child: Column(
            children: [
              for (final r in rows)
                ListTile(
                  dense: true,
                  title: Text(nameOf(items, r['item_id'] as String?)),
                  subtitle: Text(
                      'Qty ${Fmt.qty(r['qty'] as num?)} × '
                      '${Fmt.money((r['unit_price'] as num?)?.toDouble())}'),
                  trailing: Text(
                    Fmt.money(((r['qty'] as num?)?.toDouble() ?? 0) *
                        ((r['unit_price'] as num?)?.toDouble() ?? 0)),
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

class _Payments extends ConsumerWidget {
  const _Payments({
    required this.db,
    required this.purchaseId,
    required this.supplierId,
  });

  final Db db;
  final String purchaseId;
  final String? supplierId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch('supplier_payments',
          where: 'purchase_id = ?', vars: [purchaseId], orderBy: 'paid_at'),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        if (rows.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('No payments yet'),
          );
        }
        return Card(
          child: Column(
            children: [
              for (final r in rows)
                ListTile(
                  dense: true,
                  leading: const Icon(Icons.payments_outlined,
                      color: AppTheme.primary),
                  title: Text(Fmt.money((r['amount'] as num?)?.toDouble())),
                  subtitle: Text(
                      '${r['method'] ?? ''} · ${Fmt.dateTime(r['paid_at'] as String?)}'),
                ),
            ],
          ),
        );
      },
    );
  }
}
