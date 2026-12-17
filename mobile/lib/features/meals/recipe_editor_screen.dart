import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/data_providers.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';

class _IngLine {
  _IngLine({this.itemId});
  String? itemId;
  final qtyCtrl = TextEditingController();
  void dispose() => qtyCtrl.dispose();
}

class RecipeEditorScreen extends ConsumerStatefulWidget {
  const RecipeEditorScreen({super.key, this.recipe});

  /// Existing recipe map for editing; null = create.
  final Map<String, Object?>? recipe;

  @override
  ConsumerState<RecipeEditorScreen> createState() => _RecipeEditorScreenState();
}

class _RecipeEditorScreenState extends ConsumerState<RecipeEditorScreen> {
  final _name = TextEditingController();
  final _nameUr = TextEditingController();
  final _baseServings = TextEditingController(text: '1');
  String _mealType = 'lunch';
  final List<_IngLine> _ings = [_IngLine()];
  bool _busy = false;

  bool get _editing => widget.recipe != null;

  @override
  void initState() {
    super.initState();
    final r = widget.recipe;
    if (r != null) {
      _name.text = '${r['name'] ?? ''}';
      _nameUr.text = '${r['name_ur'] ?? ''}';
      _baseServings.text = '${r['base_servings'] ?? 1}';
      _mealType = '${r['meal_type'] ?? 'lunch'}';
      _loadIngredients(r['id'] as String);
    }
  }

  Future<void> _loadIngredients(String recipeId) async {
    final db = ref.read(dbHelperProvider);
    final rows = await db.query(
      'SELECT * FROM recipe_ingredients WHERE recipe_id = ?',
      [recipeId],
    );
    if (!mounted) return;
    setState(() {
      _ings
        ..clear()
        ..addAll([
          for (final r in rows)
            _IngLine(itemId: r['item_id'] as String?)
              ..qtyCtrl.text = '${r['qty'] ?? ''}',
        ]);
      if (_ings.isEmpty) _ings.add(_IngLine());
    });
  }

  @override
  void dispose() {
    _name.dispose();
    _nameUr.dispose();
    _baseServings.dispose();
    for (final l in _ings) {
      l.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Recipe name required')));
      return;
    }
    final ingredients = [
      for (final l in _ings)
        if (l.itemId != null && (double.tryParse(l.qtyCtrl.text) ?? 0) > 0)
          {
            'item_id': l.itemId,
            'qty': double.tryParse(l.qtyCtrl.text) ?? 0,
          },
    ];
    setState(() => _busy = true);
    try {
      if (_editing) {
        // Recipes have no update sync op — apply locally; server copy is
        // replaced on next pull after an online PATCH (kept simple here).
        final db = ref.read(dbHelperProvider);
        final id = widget.recipe!['id'] as String;
        final existing = await db.byId('recipes', id);
        if (existing != null) {
          await db.upsert('recipes', {
            ...existing,
            'name': _name.text.trim(),
            'name_ur': _nameUr.text.trim().isEmpty ? null : _nameUr.text.trim(),
            'meal_type': _mealType,
            'base_servings': double.tryParse(_baseServings.text) ?? 1,
          });
          await db.deleteWhere('recipe_ingredients', 'recipe_id = ?', [id]);
          for (final ing in ingredients) {
            await db.upsert('recipe_ingredients', {
              'id': newId(),
              'recipe_id': id,
              'item_id': ing['item_id'],
              'qty': ing['qty'],
            });
          }
        }
      } else {
        await ref.read(repoProvider).createRecipe({
          'name': _name.text.trim(),
          'name_ur': _nameUr.text.trim().isEmpty ? null : _nameUr.text.trim(),
          'meal_type': _mealType,
          'base_servings': double.tryParse(_baseServings.text) ?? 1,
          'ingredients': ingredients,
        });
      }
      if (mounted) context.pop();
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
    final items = ref.watch(itemsProvider).value ?? const [];

    return AppScaffold(
      title: _editing ? 'Edit Recipe' : 'New Recipe',
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Recipe name *'),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _nameUr,
            decoration: const InputDecoration(labelText: 'نام (Urdu, optional)'),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  value: _mealType,
                  decoration: const InputDecoration(labelText: 'Meal type'),
                  items: const [
                    DropdownMenuItem(value: 'breakfast', child: Text('Breakfast')),
                    DropdownMenuItem(value: 'lunch', child: Text('Lunch')),
                    DropdownMenuItem(value: 'dinner', child: Text('Dinner')),
                    DropdownMenuItem(value: 'snack', child: Text('Snack')),
                  ],
                  onChanged: (v) => setState(() => _mealType = v ?? 'lunch'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextField(
                  controller: _baseServings,
                  keyboardType: const TextInputType.numberWithOptions(
                      decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration:
                      const InputDecoration(labelText: 'Base servings'),
                ),
              ),
            ],
          ),
          const SectionTitle('Ingredients (qty per base servings)'),
          for (var i = 0; i < _ings.length; i++) _ingRow(items, i),
          TextButton.icon(
            onPressed: () => setState(() => _ings.add(_IngLine())),
            icon: const Icon(Icons.add),
            label: const Text('Add ingredient'),
          ),
          const SizedBox(height: 16),
          ElevatedButton(
            onPressed: _busy ? null : _save,
            child: Text(_editing ? 'Save recipe' : 'Create recipe'),
          ),
        ],
      ),
    );
  }

  Widget _ingRow(List<Map<String, Object?>> items, int i) {
    final l = _ings[i];
    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Row(
          children: [
            Expanded(
              flex: 3,
              child: DropdownButtonFormField<String>(
                value: l.itemId,
                decoration: const InputDecoration(labelText: 'Item'),
                items: [
                  for (final it in items)
                    DropdownMenuItem(
                      value: it['id'] as String,
                      child: Text('${it['name'] ?? ''}',
                          overflow: TextOverflow.ellipsis),
                    ),
                ],
                onChanged: (v) => setState(() => l.itemId = v),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: l.qtyCtrl,
                keyboardType: const TextInputType.numberWithOptions(
                    decimal: true),
                inputFormatters: [
                  FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                ],
                decoration: const InputDecoration(labelText: 'Qty'),
              ),
            ),
            IconButton(
              icon: const Icon(Icons.close),
              onPressed: _ings.length > 1
                  ? () => setState(() => _ings.removeAt(i))
                  : null,
            ),
          ],
        ),
      ),
    );
  }
}
