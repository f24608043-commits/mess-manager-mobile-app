import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/remote/refresh.dart';

class PurchasesScreen extends ConsumerWidget {
  const PurchasesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final suppliers = ref.watch(suppliersProvider).value ?? const [];

    String supplierName(String? id) {
      for (final s in suppliers) {
        if (s['id'] == id) return '${s['name'] ?? ''}';
      }
      return 'No supplier';
    }

    return TabScaffold(
      index: 2,
      title: 'Purchases',
      actions: [
        IconButton(
          icon: const Icon(Icons.add),
          onPressed: () => context.push('/purchases/new'),
        ),
      ],
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => context.push('/purchases/new'),
        icon: const Icon(Icons.add),
        label: const Text('New Purchase'),
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.read(refresherProvider).purchases(),
        child: StreamBuilder<List<Map<String, Object?>>>(
          stream: db.watch('purchases', orderBy: 'purchase_date DESC'),
          builder: (context, snap) {
            final rows = snap.data ?? const [];
            if (rows.isEmpty) {
              return ListView(
                children: const [
                  SizedBox(height: 120),
                  EmptyState(message: 'No purchases yet'),
                ],
              );
            }
            return ListView.builder(
              itemCount: rows.length,
              itemBuilder: (_, i) {
                final p = rows[i];
                final total = (p['total'] as num?)?.toDouble() ?? 0;
                final paid = (p['amount_paid'] as num?)?.toDouble() ?? 0;
                final due = total - paid;
                return Card(
                  margin: const EdgeInsets.symmetric(
                      horizontal: 16, vertical: 4),
                  child: ListTile(
                    title: Text(supplierName(p['supplier_id'] as String?)),
                    subtitle: Text(
                      '${p['invoice_no'] ?? 'No invoice'} · '
                      '${Fmt.date(p['purchase_date'] as String?)}',
                    ),
                    trailing: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Text(Fmt.money(total),
                            style:
                                const TextStyle(fontWeight: FontWeight.bold)),
                        Text(
                          due <= 0.01
                              ? 'PAID'
                              : 'Due ${Fmt.money(due)}',
                          style: TextStyle(
                            fontSize: 11,
                            color: due <= 0.01
                                ? AppTheme.primary
                                : AppTheme.outStock,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                    onTap: () => context.push('/purchases/${p['id']}'),
                  ),
                );
              },
            );
          },
        ),
      ),
    );
  }
}
