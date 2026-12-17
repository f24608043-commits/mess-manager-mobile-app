import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';

class PrepareMealScreen extends ConsumerStatefulWidget {
  const PrepareMealScreen({super.key, this.plan});

  /// Optional meal_plan row to prefill from.
  final Map<String, Object?>? plan;

  @override
  ConsumerState<PrepareMealScreen> createState() => _PrepareMealScreenState();
}

class _PrepareMealScreenState extends ConsumerState<PrepareMealScreen> {
  final _name = TextEditingController();
  final _date = TextEditingController();
  final _cook = TextEditingController();
  final _expense = TextEditingController(text: '0');

  String _mealType = 'lunch';
  String? _recipeId;
  double _servings = 50;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final p = widget.plan;
    _date.text = p?['plan_date'] != null
        ? Fmt.day('${p!['plan_date']}')
        : DateFormat('yyyy-MM-dd').format(DateTime.now());
    _mealType = '${p?['meal_type'] ?? 'lunch'}';
    _recipeId = p?['recipe_id'] as String?;
    _servings = (p?['planned_servings'] as num?)?.toDouble() ?? 50;
    _name.text = '${p?['meal_type'] ?? 'Meal'} — ${Fmt.day(_date.text)}';
  }

  @override
  void dispose() {
    _name.dispose();
    _date.dispose();
    _cook.dispose();
    _expense.dispose();
    super.dispose();
  }

  Future<void> _confirm() async {
    if (_recipeId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Pick a recipe first')),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      final id = await ref.read(repoProvider).createMeal({
        'name': _name.text.trim().isEmpty ? 'Meal' : _name.text.trim(),
        'meal_date': _date.text.trim(),
        'meal_type': _mealType,
        'planned_servings': _servings,
        'recipe_id': _recipeId,
        'meal_plan_id': widget.plan?['id'],
        'cook_name': _cook.text.trim().isEmpty ? null : _cook.text.trim(),
        'cooking_expense': double.tryParse(_expense.text) ?? 0,
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Meal cooked — stock issued')),
        );
        context.pushReplacement('/meals/$id');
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

  @override
  Widget build(BuildContext context) {
    final db = ref.watch(dbHelperProvider);
    final items = ref.watch(itemsProvider).value ?? const [];
    final recipes = ref.watch(_recipesProvider).value ?? const [];

    double itemQty(String id) {
      for (final i in items) {
        if (i['id'] == id) return (i['qty'] as num?)?.toDouble() ?? 0;
      }
      return 0;
    }

    return AppScaffold(
      title: 'Prepare Meal',
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Meal name'),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _date,
                  decoration:
                      const InputDecoration(labelText: 'Date (YYYY-MM-DD)'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: DropdownButtonFormField<String>(
                  value: _mealType,
                  decoration: const InputDecoration(labelText: 'Type'),
                  items: const [
                    DropdownMenuItem(value: 'breakfast', child: Text('Breakfast')),
                    DropdownMenuItem(value: 'lunch', child: Text('Lunch')),
                    DropdownMenuItem(value: 'dinner', child: Text('Dinner')),
                    DropdownMenuItem(value: 'snack', child: Text('Snack')),
                  ],
                  onChanged: (v) => setState(() => _mealType = v ?? 'lunch'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  value: _recipeId,
                  decoration: const InputDecoration(labelText: 'Recipe'),
                  items: [
                    for (final r in recipes)
                      DropdownMenuItem(
                        value: r['id'] as String,
                        child: Text('${r['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setState(() => _recipeId = v),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              const Text('Servings',
                  style: TextStyle(fontWeight: FontWeight.w600)),
              const Spacer(),
              IconButton(
                icon: const Icon(Icons.remove_circle_outline),
                onPressed: () => setState(() =>
                    _servings = (_servings - 5).clamp(1, 10000)),
              ),
              Text('${_servings.toStringAsFixed(0)}',
                  style: const TextStyle(
                      fontSize: 18, fontWeight: FontWeight.bold)),
              IconButton(
                icon: const Icon(Icons.add_circle_outline),
                onPressed: () =>
                    setState(() => _servings = (_servings + 5).clamp(1, 10000)),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _cook,
                  decoration: const InputDecoration(labelText: 'Cook name'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _expense,
                  keyboardType: const TextInputType.numberWithOptions(
                      decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration:
                      const InputDecoration(labelText: 'Cooking cost (Rs.)'),
                ),
              ),
            ],
          ),
          const SectionTitle('Ingredients needed'),
          if (_recipeId == null)
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 16),
              child: Text('Select a recipe to see ingredients'),
            )
          else
            _IngredientPreview(
              db: db,
              recipeId: _recipeId!,
              servings: _servings,
              itemQty: itemQty,
              items: items,
            ),
          const SizedBox(height: 20),
          ElevatedButton.icon(
            onPressed: _busy ? null : _confirm,
            icon: const Icon(Icons.soup_kitchen),
            label: Text(_busy ? 'Cooking…' : 'Confirm & issue stock'),
          ),
        ],
      ),
    );
  }
}

final _recipesProvider =
    StreamProvider<List<Map<String, Object?>>>((ref) {
  return ref.watch(dbHelperProvider).watch('recipes', orderBy: 'name');
});

class _IngredientPreview extends StatelessWidget {
  const _IngredientPreview({
    required this.db,
    required this.recipeId,
    required this.servings,
    required this.itemQty,
    required this.items,
  });

  final Db db;
  final String recipeId;
  final double servings;
  final double Function(String) itemQty;
  final List<Map<String, Object?>> items;

  String itemName(String id) {
    for (final i in items) {
      if (i['id'] == id) return '${i['name'] ?? ''}';
    }
    return id;
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<List<Map<String, Object?>>>(
      future: db.query(
        'SELECT * FROM recipe_ingredients WHERE recipe_id = ?',
        [recipeId],
      ),
      builder: (context, snap) {
        final ings = snap.data ?? const [];
        if (ings.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('Recipe has no ingredients'),
          );
        }
        // base servings of the recipe
        return FutureBuilder<Map<String, Object?>?>(
          future: db.byId('recipes', recipeId),
          builder: (context, rsnap) {
            final base =
                (rsnap.data?['base_servings'] as num?)?.toDouble() ?? 1;
            final factor = base > 0 ? servings / base : servings;
            double totalCost = 0;
            final rows = <Widget>[];
            for (final ing in ings) {
              final itemId = ing['item_id'] as String;
              final need =
                  ((ing['qty'] as num?)?.toDouble() ?? 0) * factor;
              final have = itemQty(itemId);
              final avg = _avgCost(items, itemId);
              totalCost += need * avg;
              final short = have < need;
              rows.add(ListTile(
                dense: true,
                title: Text(itemName(itemId)),
                subtitle: Text(
                  'Need ${Fmt.qty(need)} · have ${Fmt.qty(have)}',
                ),
                trailing: Text(
                  short ? 'SHORT' : 'OK',
                  style: TextStyle(
                    color: short ? AppTheme.outStock : AppTheme.primary,
                    fontWeight: FontWeight.bold,
                    fontSize: 12,
                  ),
                ),
              ));
            }
            return Column(
              children: [
                Card(
                  margin: const EdgeInsets.symmetric(horizontal: 16),
                  child: Column(children: rows),
                ),
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(
                    'Estimated ingredient cost: ${Fmt.money(totalCost)}',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            );
          },
        );
      },
    );
  }

  double _avgCost(List<Map<String, Object?>> items, String id) {
    for (final i in items) {
      if (i['id'] == id) {
        return (i['avg_cost'] as num?)?.toDouble() ?? 0;
      }
    }
    return 0;
  }
}
