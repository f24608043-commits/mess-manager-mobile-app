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

class MealDetailScreen extends ConsumerWidget {
  const MealDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final items = ref.watch(itemsProvider).value ?? const [];

    String itemName(String? itemId) {
      for (final i in items) {
        if (i['id'] == itemId) return '${i['name'] ?? ''}';
      }
      return '—';
    }

    return AppScaffold(
      title: 'Meal',
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('meals', where: 'id = ?', vars: [id]),
        builder: (context, snap) {
          final m = snap.data?.isNotEmpty == true ? snap.data!.first : null;
          if (m == null) {
            return const EmptyState(message: 'Meal not found');
          }
          final completed = m['status'] == 'completed';
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('${m['name'] ?? 'Meal'}',
                          style: const TextStyle(
                              fontSize: 20, fontWeight: FontWeight.bold)),
                      const SizedBox(height: 6),
                      Text(
                        '${Fmt.date(m['meal_date'] as String?)} · '
                        '${m['meal_type'] ?? ''} · status: ${m['status']}',
                        style: TextStyle(color: Colors.grey.shade700),
                      ),
                      Text(
                        'Planned ${Fmt.qty(m['planned_servings'] as num?)} · '
                        'Actual ${Fmt.qty(m['actual_servings'] as num?)} · '
                        'Cook: ${m['cook_name'] ?? '—'}',
                        style: TextStyle(color: Colors.grey.shade700),
                      ),
                      if (((m['cooking_expense'] as num?) ?? 0) > 0)
                        Text('Cooking cost: ${Fmt.money((m['cooking_expense'] as num?)?.toDouble())}'),
                    ],
                  ),
                ),
              ),
              const SectionTitle('Ingredients issued'),
              _Rows(
                db: db,
                table: 'meal_consumptions',
                column: 'meal_id',
                idValue: id,
                nameOf: itemName,
              ),
              const SectionTitle('Returns'),
              _Rows(
                db: db,
                table: 'meal_returns',
                column: 'meal_id',
                idValue: id,
                nameOf: itemName,
                signed: true,
              ),
              if (!completed) ...[
                const SectionTitle('Complete meal'),
                _CompleteCard(meal: m, db: db, items: items),
              ],
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: () => context.push('/meals/prepare'),
                icon: const Icon(Icons.repeat),
                label: const Text('Repeat this meal'),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _Rows extends ConsumerWidget {
  const _Rows({
    required this.db,
    required this.table,
    required this.column,
    required this.idValue,
    required this.nameOf,
    this.signed = false,
  });

  final Db db;
  final String table;
  final String column;
  final String idValue;
  final String Function(String?) nameOf;
  final bool signed;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch(table, where: '$column = ?', vars: [idValue]),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        if (rows.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('None'),
          );
        }
        return Card(
          child: Column(
            children: [
              for (final r in rows)
                ListTile(
                  dense: true,
                  title: Text(nameOf(r['item_id'] as String?)),
                  trailing: Text(
                    '${signed ? '+' : '−'}${Fmt.qty(r['qty'] as num?)}',
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      color: signed ? AppTheme.primary : AppTheme.outStock,
                    ),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}

class _CompleteCard extends ConsumerStatefulWidget {
  const _CompleteCard({
    required this.meal,
    required this.db,
    required this.items,
  });

  final Map<String, Object?> meal;
  final Db db;
  final List<Map<String, Object?>> items;

  @override
  ConsumerState<_CompleteCard> createState() => _CompleteCardState();
}

class _CompleteCardState extends ConsumerState<_CompleteCard> {
  final _actual = TextEditingController();
  final _wasteQty = TextEditingController(text: '0');
  final _wasteCost = TextEditingController(text: '0');
  final Map<String, TextEditingController> _returns = {};
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _actual.text = '${widget.meal['planned_servings'] ?? ''}';
    // One return field per consumed ingredient.
    widget.db
        .query('SELECT item_id FROM meal_consumptions WHERE meal_id = ?',
            [widget.meal['id']])
        .then((rows) {
      if (!mounted) return;
      setState(() {
        for (final r in rows) {
          final iid = r['item_id'] as String;
          _returns.putIfAbsent(iid, () => TextEditingController(text: '0'));
        }
      });
    });
  }

  @override
  void dispose() {
    _actual.dispose();
    _wasteQty.dispose();
    _wasteCost.dispose();
    for (final c in _returns.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _complete() async {
    setState(() => _busy = true);
    try {
      final returns = <Map<String, dynamic>>[
        for (final e in _returns.entries)
          if ((double.tryParse(e.value.text) ?? 0) > 0)
            {'item_id': e.key, 'qty': double.tryParse(e.value.text) ?? 0},
      ];
      await ref.read(repoProvider).completeMeal('${widget.meal['id']}', {
        'actual_servings': double.tryParse(_actual.text),
        'returns': returns,
        'waste_qty': double.tryParse(_wasteQty.text) ?? 0,
        'waste_cost': double.tryParse(_wasteCost.text) ?? 0,
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Meal completed')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('Error: $e')));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _itemName(String id) {
    for (final i in widget.items) {
      if (i['id'] == id) return '${i['name'] ?? ''}';
    }
    return id;
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            TextField(
              controller: _actual,
              keyboardType:
                  const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [
                FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
              ],
              decoration:
                  const InputDecoration(labelText: 'Actual servings'),
            ),
            const SizedBox(height: 12),
            if (_returns.isEmpty)
              const Text('No ingredients to return')
            else
              for (final e in _returns.entries)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Row(
                    children: [
                      Expanded(child: Text(_itemName(e.key))),
                      SizedBox(
                        width: 90,
                        child: TextField(
                          controller: e.value,
                          keyboardType: const TextInputType.numberWithOptions(
                              decimal: true),
                          inputFormatters: [
                            FilteringTextInputFormatter.allow(
                                RegExp(r'[0-9.]')),
                          ],
                          decoration: const InputDecoration(
                              labelText: 'Return qty', isDense: true),
                        ),
                      ),
                    ],
                  ),
                ),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _wasteQty,
                    keyboardType: const TextInputType.numberWithOptions(
                        decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                    ],
                    decoration:
                        const InputDecoration(labelText: 'Waste qty'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _wasteCost,
                    keyboardType: const TextInputType.numberWithOptions(
                        decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                    ],
                    decoration:
                        const InputDecoration(labelText: 'Waste cost (Rs.)'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: _busy ? null : _complete,
                child: Text(_busy ? 'Saving…' : 'Complete meal'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
