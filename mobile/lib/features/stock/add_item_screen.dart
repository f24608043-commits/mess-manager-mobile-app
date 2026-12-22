import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/data_providers.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';

class AddItemScreen extends ConsumerStatefulWidget {
  const AddItemScreen({super.key, this.item});

  /// When non-null the form edits this item (local update + resync note).
  final Map<String, Object?>? item;

  @override
  ConsumerState<AddItemScreen> createState() => _AddItemScreenState();
}

class _AddItemScreenState extends ConsumerState<AddItemScreen> {
  final _name = TextEditingController();
  final _nameUr = TextEditingController();
  final _minStock = TextEditingController(text: '0');
  final _location = TextEditingController();
  final _openingQty = TextEditingController(text: '0');
  final _openingCost = TextEditingController(text: '0');

  String? _categoryId;
  String? _unitId;
  String? _warehouseId;
  bool _tracksExpiry = false;
  bool _busy = false;

  bool get _editing => widget.item != null;

  @override
  void initState() {
    super.initState();
    final it = widget.item;
    if (it != null) {
      _name.text = '${it['name'] ?? ''}';
      _nameUr.text = '${it['name_ur'] ?? ''}';
      _minStock.text = '${it['min_stock'] ?? 0}';
      _location.text = '${it['storage_location'] ?? ''}';
      _categoryId = it['category_id'] as String?;
      _unitId = it['unit_id'] as String?;
      _warehouseId = it['warehouse_id'] as String?;
      _tracksExpiry = it['tracks_expiry'] == true || it['tracks_expiry'] == 1;
    }
  }

  @override
  void dispose() {
    _name.dispose();
    _nameUr.dispose();
    _minStock.dispose();
    _location.dispose();
    _openingQty.dispose();
    _openingCost.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (_name.text.trim().isEmpty) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Name is required')));
      return;
    }
    setState(() => _busy = true);
    try {
      if (_editing) {
        await _update();
      } else {
        await ref.read(repoProvider).createItem(
              name: _name.text.trim(),
              nameUr: _nameUr.text.trim().isEmpty ? null : _nameUr.text.trim(),
              categoryId: _categoryId,
              unitId: _unitId,
              minStock: double.tryParse(_minStock.text) ?? 0,
              storageLocation:
                  _location.text.trim().isEmpty ? null : _location.text.trim(),
              warehouseId: _warehouseId,
              tracksExpiry: _tracksExpiry,
              openingQty: double.tryParse(_openingQty.text) ?? 0,
              openingCost: double.tryParse(_openingCost.text) ?? 0,
            );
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

  Future<void> _update() async {
    // Local update; item updates are not part of the sync op list, so the
    // server copy is refreshed on next pull (or PATCH when online).
    final db = ref.read(dbHelperProvider);
    final id = widget.item!['id'] as String;
    final existing = await db.byId('items', id);
    if (existing != null) {
      await db.upsert('items', {
        ...existing,
        'name': _name.text.trim(),
        'name_ur': _nameUr.text.trim().isEmpty ? null : _nameUr.text.trim(),
        'category_id': _categoryId,
        'unit_id': _unitId,
        'min_stock': double.tryParse(_minStock.text) ?? 0,
        'storage_location':
            _location.text.trim().isEmpty ? null : _location.text.trim(),
        'warehouse_id': _warehouseId,
        'tracks_expiry': _tracksExpiry,
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final categories = ref.watch(categoriesProvider).valueOrNull ?? const [];
    final units = ref.watch(unitsProvider).valueOrNull ?? const [];
    final warehouses = ref.watch(warehousesProvider).valueOrNull ?? const [];
    final itemCategories = categories
        .where((c) => (c['type'] as String? ?? 'item') == 'item')
        .toList();

    return AppScaffold(
      title: _editing ? 'Edit Item' : 'Add Item',
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Item name (English) *'),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _nameUr,
            decoration: const InputDecoration(labelText: 'نام (Urdu, optional)'),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _categoryId,
            decoration: const InputDecoration(labelText: 'Category'),
            items: [
              for (final c in itemCategories)
                DropdownMenuItem(
                  value: c['id'] as String,
                  child: Text('${c['name'] ?? ''}'),
                ),
            ],
            onChanged: (v) => setState(() => _categoryId = v),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _unitId,
            decoration: const InputDecoration(labelText: 'Unit'),
            items: [
              for (final u in units)
                DropdownMenuItem(
                  value: u['id'] as String,
                  child: Text('${u['name'] ?? u['code'] ?? ''}'),
                ),
            ],
            onChanged: (v) => setState(() => _unitId = v),
          ),
          const SizedBox(height: 14),
          DropdownButtonFormField<String>(
            initialValue: _warehouseId,
            decoration: const InputDecoration(labelText: 'Location / Warehouse'),
            items: [
              for (final w in warehouses)
                DropdownMenuItem(
                  value: w['id'] as String,
                  child: Text('${w['name'] ?? ''}'),
                ),
            ],
            onChanged: (v) => setState(() => _warehouseId = v),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _minStock,
            keyboardType:
                const TextInputType.numberWithOptions(decimal: true),
            inputFormatters: [
              FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
            ],
            decoration: const InputDecoration(
              labelText: 'Minimum stock (alert level)',
            ),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _location,
            decoration: const InputDecoration(
              labelText: 'Storage location (e.g. Rack A2)',
            ),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Tracks expiry date'),
            value: _tracksExpiry,
            activeColor: AppTheme.primary,
            onChanged: (v) => setState(() => _tracksExpiry = v),
          ),
          if (!_editing) ...[
            const SectionTitle('Opening stock (optional)'),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _openingQty,
                    keyboardType: const TextInputType.numberWithOptions(
                        decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                    ],
                    decoration: const InputDecoration(labelText: 'Qty'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: TextField(
                    controller: _openingCost,
                    keyboardType: const TextInputType.numberWithOptions(
                        decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                    ],
                    decoration:
                        const InputDecoration(labelText: 'Unit cost (Rs.)'),
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 24),
          ElevatedButton(
            onPressed: _busy ? null : _save,
            child: Text(_editing ? 'Save changes' : 'Add item'),
          ),
        ],
      ),
    );
  }
}
