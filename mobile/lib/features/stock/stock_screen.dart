import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/remote/refresh.dart';

final _stockSearchProvider = StateProvider<String>((ref) => '');
final _stockCategoryProvider = StateProvider<String?>((ref) => null);

class StockScreen extends ConsumerWidget {
  const StockScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final itemsAsync = ref.watch(itemsProvider);
    final q = ref.watch(_stockSearchProvider).toLowerCase();
    final catId = ref.watch(_stockCategoryProvider);
    final categories =
        ref.watch(categoriesProvider).value ?? const [];
    final refresher = ref.read(refresherProvider);

    return TabScaffold(
      index: 1,
      title: 'Stock',
      actions: [
        IconButton(
          icon: const Icon(Icons.sync),
          onPressed: refresher.core,
        ),
      ],
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => context.push('/items/new'),
        icon: const Icon(Icons.add),
        label: const Text('Add Item'),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: TextField(
              decoration: const InputDecoration(
                hintText: 'Search items…',
                prefixIcon: Icon(Icons.search),
              ),
              onChanged: (v) =>
                  ref.read(_stockSearchProvider.notifier).state = v,
            ),
          ),
          SizedBox(
            height: 52,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              children: [
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: const Text('All'),
                    selected: catId == null,
                    onSelected: (_) => ref
                        .read(_stockCategoryProvider.notifier)
                        .state = null,
                  ),
                ),
                for (final c in categories)
                  if ((c['type'] as String? ?? 'item') == 'item')
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        label: Text('${c['name'] ?? ''}'),
                        selected: catId == c['id'],
                        onSelected: (_) => ref
                            .read(_stockCategoryProvider.notifier)
                            .state = c['id'] as String?,
                      ),
                    ),
              ],
            ),
          ),
          Expanded(
            child: itemsAsync.when(
              loading: () =>
                  const Center(child: CircularProgressIndicator()),
              error: (e, _) => Center(child: Text('Error: $e')),
              data: (items) {
                final filtered = items.where((i) {
                  if (catId != null && i['category_id'] != catId) {
                    return false;
                  }
                  if (q.isEmpty) return true;
                  final name = '${i['name'] ?? ''} ${i['name_ur'] ?? ''}'
                      .toLowerCase();
                  return name.contains(q);
                }).toList();
                if (filtered.isEmpty) {
                  return const EmptyState(message: 'No items found');
                }
                return RefreshIndicator(
                  onRefresh: () async => refresher.core(),
                  child: ListView.builder(
                    itemCount: filtered.length,
                    itemBuilder: (_, idx) => _ItemTile(item: filtered[idx]),
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class _ItemTile extends StatelessWidget {
  const _ItemTile({required this.item});
  final Map<String, Object?> item;

  @override
  Widget build(BuildContext context) {
    final qty = (item['qty'] as num?)?.toDouble() ?? 0;
    final min = (item['min_stock'] as num?)?.toDouble() ?? 0;
    final value = (item['stock_value'] as num?)?.toDouble() ?? 0;
    final status = qty <= 0 ? 'out' : (qty <= min ? 'low' : null);

    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: ListTile(
        title: Text('${item['name'] ?? '—'}'),
        subtitle: Text(
          '${item['category_name'] ?? 'Uncategorized'} · '
          '${Fmt.qty(qty)} ${item['unit_code'] ?? ''}',
        ),
        trailing: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(Fmt.money(value),
                style: const TextStyle(fontWeight: FontWeight.w600)),
            if (status != null)
              Text(
                status == 'out' ? 'OUT OF STOCK' : 'LOW',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.bold,
                  color:
                      status == 'out' ? AppTheme.outStock : AppTheme.lowStock,
                ),
              ),
          ],
        ),
        onTap: () => context.push('/items/${item['id']}'),
      ),
    );
  }
}
