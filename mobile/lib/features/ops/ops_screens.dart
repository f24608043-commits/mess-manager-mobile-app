import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/auth.dart';
import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';
import '../../data/remote/refresh.dart';

String _today() => DateTime.now().toIso8601String().substring(0, 10);

// ==================================================================== ISSUES

class IssuesScreen extends ConsumerWidget {
  const IssuesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return AppScaffold(
      title: 'Stock Issues',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _newIssue(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('New issue'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('stock_issues', orderBy: 'issued_at DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No issues recorded');
          }
          return RefreshIndicator(
            onRefresh: () => ref.read(refresherProvider).issues(),
            child: ListView.builder(
              itemCount: rows.length,
              itemBuilder: (_, i) {
                final r = rows[i];
                return Card(
                  margin: const EdgeInsets.symmetric(
                      horizontal: 16, vertical: 4),
                  child: ListTile(
                    leading: const Icon(Icons.outbox,
                        color: AppTheme.primary),
                    title: Text('${r['purpose'] ?? 'Issue'}'),
                    subtitle: Text(
                      '${r['recipient'] ?? ''} · ${Fmt.dateTime(r['issued_at'] as String?)}',
                    ),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }

  Future<void> _newIssue(BuildContext context, WidgetRef ref) async {
    final purpose = TextEditingController();
    final recipient = TextEditingController();
    final items = ref.read(itemsProvider).value ?? const [];
    final picked = <String, double>{};
    final qtyCtrls = <String, TextEditingController>{};

    final ok = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.only(
            bottom: MediaQuery.of(ctx).viewInsets.bottom,
            left: 16,
            right: 16,
            top: 16,
          ),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('New stock issue',
                    style: TextStyle(
                        fontSize: 18, fontWeight: FontWeight.bold)),
                const SizedBox(height: 12),
                TextField(
                  controller: purpose,
                  decoration:
                      const InputDecoration(labelText: 'Purpose'),
                ),
                TextField(
                  controller: recipient,
                  decoration:
                      const InputDecoration(labelText: 'Recipient (optional)'),
                ),
                const SizedBox(height: 12),
                for (final it in items)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text('${it['name'] ?? ''}',
                              overflow: TextOverflow.ellipsis),
                        ),
                        SizedBox(
                          width: 80,
                          child: TextField(
                            controller: qtyCtrls.putIfAbsent(
                                '${it['id']}',
                                () => TextEditingController()),
                            keyboardType: const TextInputType.numberWithOptions(
                                decimal: true),
                            inputFormatters: [
                              FilteringTextInputFormatter.allow(
                                  RegExp(r'[0-9.]')),
                            ],
                            decoration: const InputDecoration(
                                labelText: 'Qty', isDense: true),
                            onChanged: (v) {
                              final q = double.tryParse(v) ?? 0;
                              if (q > 0) {
                                picked['${it['id']}'] = q;
                              } else {
                                picked.remove('${it['id']}');
                              }
                            },
                          ),
                        ),
                      ],
                    ),
                  ),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Issue stock'),
                ),
                const SizedBox(height: 16),
              ],
            ),
          ),
        ),
      ),
    );
    if (ok != true) return;
    if (picked.isEmpty) return;
    await ref.read(repoProvider).createIssue({
      'purpose': purpose.text.trim().isEmpty ? 'general' : purpose.text.trim(),
      'recipient': recipient.text.trim().isEmpty ? null : recipient.text.trim(),
      'issued_at': DateTime.now().toIso8601String(),
      'items': [
        for (final e in picked.entries)
          {'item_id': e.key, 'qty': e.value},
      ],
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Issue recorded')));
    }
  }
}

// =================================================================== WASTAGE

class WastageScreen extends ConsumerWidget {
  const WastageScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final items = ref.watch(itemsProvider).value ?? const [];

    String itemName(String? id) {
      for (final i in items) {
        if (i['id'] == id) return '${i['name'] ?? ''}';
      }
      return '—';
    }

    return AppScaffold(
      title: 'Wastage',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _newWastage(context, ref, items),
        icon: const Icon(Icons.add),
        label: const Text('Record wastage'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('wastage', orderBy: 'wastage_date DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No wastage recorded');
          }
          return ListView.builder(
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final r = rows[i];
              return Card(
                margin: const EdgeInsets.symmetric(
                    horizontal: 16, vertical: 4),
                child: ListTile(
                  leading: const Icon(Icons.delete_sweep,
                      color: AppTheme.outStock),
                  title: Text(itemName(r['item_id'] as String?)),
                  subtitle: Text(
                    '${r['reason'] ?? ''} · ${Fmt.date(r['wastage_date'] as String?)}',
                  ),
                  trailing: Text(
                    '−${Fmt.qty(r['qty'] as num?)}',
                    style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        color: AppTheme.outStock),
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }

  Future<void> _newWastage(
      BuildContext context,
      WidgetRef ref,
      List<Map<String, Object?>> items) async {
    String? itemId;
    final qtyCtrl = TextEditingController();
    final reasonCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('Record wastage'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  value: itemId,
                  decoration: const InputDecoration(labelText: 'Item'),
                  items: [
                    for (final it in items)
                      DropdownMenuItem(
                        value: it['id'] as String,
                        child: Text('${it['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => itemId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: qtyCtrl,
                  keyboardType: const TextInputType.numberWithOptions(
                      decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration: const InputDecoration(labelText: 'Qty'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: reasonCtrl,
                  decoration: const InputDecoration(labelText: 'Reason'),
                ),
              ],
            ),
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
    if (ok != true || itemId == null) return;
    final qty = double.tryParse(qtyCtrl.text) ?? 0;
    if (qty <= 0) return;
    await ref.read(repoProvider).createWastage({
      'item_id': itemId,
      'qty': qty,
      'reason':
          reasonCtrl.text.trim().isEmpty ? null : reasonCtrl.text.trim(),
      'wastage_date': _today(),
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Wastage recorded')));
    }
  }
}

// ============================================================== ADJUSTMENTS

class AdjustmentsScreen extends ConsumerWidget {
  const AdjustmentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final items = ref.watch(itemsProvider).value ?? const [];
    final auth = ref.watch(authProvider);

    String itemName(String? id) {
      for (final i in items) {
        if (i['id'] == id) return '${i['name'] ?? ''}';
      }
      return '—';
    }

    return AppScaffold(
      title: 'Stock Verification',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _newAdjustment(context, ref, items),
        icon: const Icon(Icons.fact_check),
        label: const Text('Verify stock'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('stock_adjustments', orderBy: 'created_at DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No verifications yet');
          }
          return ListView.builder(
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final r = rows[i];
              final status = '${r['status'] ?? 'pending'}';
              return Card(
                margin: const EdgeInsets.symmetric(
                    horizontal: 16, vertical: 4),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(itemName(r['item_id'] as String?),
                                style: const TextStyle(
                                    fontWeight: FontWeight.w600)),
                          ),
                          Chip(
                            label: Text(status),
                            visualDensity: VisualDensity.compact,
                          ),
                        ],
                      ),
                      Text(
                        'Actual: ${Fmt.qty(r['actual_qty'] as num?)} · '
                        '${r['reason'] ?? ''} · ${Fmt.dateTime(r['created_at'] as String?)}',
                        style: TextStyle(color: Colors.grey.shade600),
                      ),
                      if (status == 'pending' && auth.isAdmin) ...[
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: FilledButton(
                                style: FilledButton.styleFrom(
                                    backgroundColor: AppTheme.primary),
                                onPressed: () => ref
                                    .read(repoProvider)
                                    .decideAdjustment('${r['id']}', true),
                                child: const Text('Approve'),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: OutlinedButton(
                                style: OutlinedButton.styleFrom(
                                    foregroundColor: AppTheme.outStock),
                                onPressed: () => ref
                                    .read(repoProvider)
                                    .decideAdjustment('${r['id']}', false),
                                child: const Text('Reject'),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }

  Future<void> _newAdjustment(
      BuildContext context,
      WidgetRef ref,
      List<Map<String, Object?>> items) async {
    String? itemId;
    final qtyCtrl = TextEditingController();
    final reasonCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('Verify stock'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  value: itemId,
                  decoration: const InputDecoration(labelText: 'Item'),
                  items: [
                    for (final it in items)
                      DropdownMenuItem(
                        value: it['id'] as String,
                        child: Text('${it['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => itemId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: qtyCtrl,
                  keyboardType: const TextInputType.numberWithOptions(
                      decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration:
                      const InputDecoration(labelText: 'Actual qty counted'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: reasonCtrl,
                  decoration: const InputDecoration(labelText: 'Reason'),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Submit'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || itemId == null) return;
    await ref.read(repoProvider).createAdjustment({
      'item_id': itemId,
      'actual_qty': double.tryParse(qtyCtrl.text) ?? 0,
      'reason':
          reasonCtrl.text.trim().isEmpty ? null : reasonCtrl.text.trim(),
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Verification submitted for approval')),
      );
    }
  }
}

// =============================================================== TRANSFERS

class TransfersScreen extends ConsumerWidget {
  const TransfersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final items = ref.watch(itemsProvider).value ?? const [];
    final warehouses = ref.watch(warehousesProvider).value ?? const [];

    String nameOf(List<Map<String, Object?>> list, String? id) {
      for (final r in list) {
        if (r['id'] == id) return '${r['name'] ?? ''}';
      }
      return '—';
    }

    return AppScaffold(
      title: 'Transfers',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _newTransfer(context, ref, items, warehouses),
        icon: const Icon(Icons.add),
        label: const Text('New transfer'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('stock_transfers', orderBy: 'created_at DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No transfers yet');
          }
          return ListView.builder(
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final r = rows[i];
              final done = r['status'] == 'completed';
              return Card(
                margin: const EdgeInsets.symmetric(
                    horizontal: 16, vertical: 4),
                child: ListTile(
                  leading: const Icon(Icons.sync_alt,
                      color: AppTheme.primary),
                  title: Text(nameOf(items, r['item_id'] as String?)),
                  subtitle: Text(
                    '${nameOf(warehouses, r['from_warehouse_id'] as String?)} → '
                    '${nameOf(warehouses, r['to_warehouse_id'] as String?)} · '
                    'Qty ${Fmt.qty(r['qty'] as num?)}',
                  ),
                  trailing: done
                      ? const Icon(Icons.check_circle,
                          color: AppTheme.primary)
                      : TextButton(
                          onPressed: () => ref
                              .read(repoProvider)
                              .completeTransfer('${r['id']}'),
                          child: const Text('Complete'),
                        ),
                ),
              );
            },
          );
        },
      ),
    );
  }

  Future<void> _newTransfer(
      BuildContext context,
      WidgetRef ref,
      List<Map<String, Object?>> items,
      List<Map<String, Object?>> warehouses) async {
    String? itemId;
    String? fromId;
    String? toId;
    final qtyCtrl = TextEditingController();
    final noteCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('New transfer'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  value: itemId,
                  decoration: const InputDecoration(labelText: 'Item'),
                  items: [
                    for (final it in items)
                      DropdownMenuItem(
                        value: it['id'] as String,
                        child: Text('${it['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => itemId = v),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: fromId,
                  decoration:
                      const InputDecoration(labelText: 'From warehouse'),
                  items: [
                    for (final w in warehouses)
                      DropdownMenuItem(
                        value: w['id'] as String,
                        child: Text('${w['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => fromId = v),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: toId,
                  decoration: const InputDecoration(labelText: 'To warehouse'),
                  items: [
                    for (final w in warehouses)
                      DropdownMenuItem(
                        value: w['id'] as String,
                        child: Text('${w['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => toId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: qtyCtrl,
                  keyboardType: const TextInputType.numberWithOptions(
                      decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration: const InputDecoration(labelText: 'Qty'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: noteCtrl,
                  decoration: const InputDecoration(labelText: 'Note'),
                ),
              ],
            ),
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
    if (ok != true || itemId == null) return;
    await ref.read(repoProvider).createTransfer({
      'item_id': itemId,
      'from_warehouse_id': fromId,
      'to_warehouse_id': toId,
      'qty': double.tryParse(qtyCtrl.text) ?? 0,
      'note': noteCtrl.text.trim().isEmpty ? null : noteCtrl.text.trim(),
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Transfer created — complete it when done')),
      );
    }
  }
}

// ============================================================= SHOPPING LIST

class ShoppingScreen extends ConsumerWidget {
  const ShoppingScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final items = ref.watch(itemsProvider).value ?? const [];
    return AppScaffold(
      title: 'Shopping List',
      body: _buildList(items),
    );
  }

  Widget _buildList(List<Map<String, Object?>> items) {
    // Suggested purchases = items below min stock, buy qty = min*2 - qty.
    final suggestions = <Map<String, Object?>>[];
    for (final i in items) {
      final qty = (i['qty'] as num?)?.toDouble() ?? 0;
      final min = (i['min_stock'] as num?)?.toDouble() ?? 0;
      if (min > 0 && qty < min) {
        suggestions.add({
          ...i,
          'buy_qty': (min * 2 - qty) > 0 ? min * 2 - qty : min,
          'est_cost': ((min * 2 - qty) > 0 ? min * 2 - qty : min) *
              ((i['avg_cost'] as num?)?.toDouble() ?? 0),
        });
      }
    }
    if (suggestions.isEmpty) {
      return const EmptyState(message: 'Nothing to buy — stock levels OK');
    }
    double total = suggestions.fold(
        0, (s, i) => s + ((i['est_cost'] as num?)?.toDouble() ?? 0));
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                const Text('Estimated total',
                    style: TextStyle(fontWeight: FontWeight.w600)),
                Text(Fmt.money(total),
                    style: const TextStyle(
                        fontWeight: FontWeight.bold,
                        color: AppTheme.primary)),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        for (final s in suggestions)
          Card(
            margin: const EdgeInsets.only(bottom: 8),
            child: ListTile(
              leading: const Icon(Icons.shopping_cart_outlined,
                  color: AppTheme.primary),
              title: Text('${s['name'] ?? ''}'),
              subtitle: Text(
                'Buy ${Fmt.qty(s['buy_qty'] as num?)} ${s['unit_code'] ?? ''}',
              ),
              trailing: Text(Fmt.money(
                  (s['est_cost'] as num?)?.toDouble())),
            ),
          ),
      ],
    );
  }
}
