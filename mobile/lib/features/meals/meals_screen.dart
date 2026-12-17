import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';
import '../../data/remote/refresh.dart';

class MealsScreen extends ConsumerWidget {
  const MealsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return DefaultTabController(
      length: 3,
      child: TabScaffold(
        index: 3,
        title: 'Meals',
        actions: const [
          // refresh handled per-tab
        ],
        body: Column(
          children: [
            const TabBar(
              labelColor: AppTheme.primary,
              tabs: [
                Tab(text: 'Plans'),
                Tab(text: 'Recipes'),
                Tab(text: 'History'),
              ],
            ),
            const Expanded(
              child: TabBarView(
                children: [
                  _PlansTab(),
                  _RecipesTab(),
                  _HistoryTab(),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// --------------------------------------------------------------------- plans

class _PlansTab extends ConsumerWidget {
  const _PlansTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final recipes = ref.watch(_recipesStreamProvider).value ?? const [];

    String recipeName(String? id) {
      for (final r in recipes) {
        if (r['id'] == id) return '${r['name'] ?? ''}';
      }
      return '';
    }

    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _addPlan(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('Plan meal'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('meal_plans', orderBy: 'plan_date DESC'),
        builder: (context, snap) {
          final plans = snap.data ?? const [];
          if (plans.isEmpty) {
            return const EmptyState(message: 'No meal plans yet');
          }
          return ListView.builder(
            padding: const EdgeInsets.all(12),
            itemCount: plans.length,
            itemBuilder: (_, i) {
              final p = plans[i];
              final status = '${p['status'] ?? 'planned'}';
              return Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  leading: CircleAvatar(
                    backgroundColor: AppTheme.primary.withOpacity(0.12),
                    child: const Icon(Icons.event,
                        color: AppTheme.primary, size: 20),
                  ),
                  title: Text(
                    '${Fmt.date(p['plan_date'] as String?)} · '
                    '${_cap('${p['meal_type'] ?? 'meal')}'}',
                  ),
                  subtitle: Text(
                    '${Fmt.qty(p['planned_servings'] as num?)} servings'
                    '${recipeName(p['recipe_id'] as String?).isNotEmpty ? ' · ${recipeName(p['recipe_id'] as String?)}' : ''}',
                  ),
                  trailing: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Chip(
                        label: Text(status),
                        visualDensity: VisualDensity.compact,
                      ),
                      IconButton(
                        icon: const Icon(Icons.soup_kitchen,
                            color: AppTheme.primary),
                        tooltip: 'Cook this meal',
                        onPressed: () => context.push(
                          '/meals/prepare',
                          extra: p,
                        ),
                      ),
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

  String _cap(String s) =>
      s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

  Future<void> _addPlan(BuildContext context, WidgetRef ref) async {
    final dateCtrl =
        TextEditingController(text: DateFormat('yyyy-MM-dd').format(DateTime.now()));
    final servingsCtrl = TextEditingController(text: '50');
    String type = 'lunch';
    String? recipeId;
    final db = ref.read(dbHelperProvider);
    final recipes = await db.query('SELECT * FROM recipes ORDER BY name');

    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('New meal plan'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: dateCtrl,
                  decoration: const InputDecoration(labelText: 'Date (YYYY-MM-DD)'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: type,
                  decoration: const InputDecoration(labelText: 'Meal type'),
                  items: const [
                    DropdownMenuItem(value: 'breakfast', child: Text('Breakfast')),
                    DropdownMenuItem(value: 'lunch', child: Text('Lunch')),
                    DropdownMenuItem(value: 'dinner', child: Text('Dinner')),
                    DropdownMenuItem(value: 'snack', child: Text('Snack')),
                  ],
                  onChanged: (v) => setD(() => type = v ?? 'lunch'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: servingsCtrl,
                  keyboardType:
                      const TextInputType.numberWithOptions(decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration: const InputDecoration(labelText: 'Planned servings'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: recipeId,
                  decoration: const InputDecoration(labelText: 'Recipe (optional)'),
                  items: [
                    for (final r in recipes)
                      DropdownMenuItem(
                        value: r['id'] as String,
                        child: Text('${r['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => recipeId = v),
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
    if (ok != true) return;
    await ref.read(repoProvider).createMealPlan({
      'plan_date': dateCtrl.text.trim(),
      'meal_type': type,
      'planned_servings': double.tryParse(servingsCtrl.text) ?? 0,
      'recipe_id': recipeId,
    });
  }
}

// ------------------------------------------------------------------- recipes

final _recipesStreamProvider =
    StreamProvider<List<Map<String, Object?>>>((ref) {
  return ref.watch(dbHelperProvider).watch('recipes', orderBy: 'name');
});

class _RecipesTab extends ConsumerWidget {
  const _RecipesTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final recipes = ref.watch(_recipesStreamProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => context.push('/recipes/new'),
        icon: const Icon(Icons.add),
        label: const Text('New recipe'),
      ),
      body: recipes.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (rows) {
          if (rows.isEmpty) {
            return const EmptyState(message: 'No recipes yet');
          }
          return RefreshIndicator(
            onRefresh: () => ref.read(refresherProvider).recipes(),
            child: ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: rows.length,
              itemBuilder: (_, i) {
                final r = rows[i];
                return Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: const Icon(Icons.menu_book,
                        color: AppTheme.primary),
                    title: Text('${r['name'] ?? ''}'),
                    subtitle: Text(
                      '${r['meal_type'] ?? ''} · serves '
                      '${Fmt.qty(r['base_servings'] as num?)}',
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () =>
                        context.push('/recipes/new', extra: r),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}

// ------------------------------------------------------------------ history

class _HistoryTab extends ConsumerWidget {
  const _HistoryTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return Scaffold(
      backgroundColor: Colors.transparent,
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('meals', orderBy: 'meal_date DESC'),
        builder: (context, snap) {
          final meals = snap.data ?? const [];
          if (meals.isEmpty) {
            return const EmptyState(message: 'No meals recorded yet');
          }
          return RefreshIndicator(
            onRefresh: () => ref.read(refresherProvider).meals(),
            child: ListView.builder(
              padding: const EdgeInsets.all(12),
              itemCount: meals.length,
              itemBuilder: (_, i) {
                final m = meals[i];
                final done = m['status'] == 'completed';
                return Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: Icon(
                      done ? Icons.check_circle : Icons.schedule,
                      color: done ? AppTheme.primary : Colors.grey,
                    ),
                    title: Text('${m['name'] ?? 'Meal'}'),
                    subtitle: Text(
                      '${Fmt.date(m['meal_date'] as String?)} · '
                      '${m['meal_type'] ?? ''} · '
                      '${Fmt.qty((m['actual_servings'] ?? m['planned_servings']) as num?)} served',
                    ),
                    trailing: Text('${m['status'] ?? ''}'),
                    onTap: () => context.push('/meals/${m['id']}'),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }
}
