import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/repositories/repository.dart';

class _Line {
  _Line({required this.itemId});
  String? itemId;
  final qty = TextEditingController(text: '1');
  final price = TextEditingController(text: '0');
}

class NewPurchaseScreen extends ConsumerStatefulWidget {
  const NewPurchaseScreen({super.key});

  @override
  ConsumerState<NewPurchaseScreen> createState() => _NewPurchaseScreenState();
}

class _NewPurchaseScreenState extends ConsumerState<NewPurchaseScreen> {
  final _invoice = TextEditingController();
  final _transport = TextEditingController(text: '0');
  final _discount = TextEditingController(text: '0');
  final _paid = TextEditingController(text: '0');
  final _notes = TextEditingController();

  String? _supplierId;
  String? _warehouseId;
  String _method = 'cash';
  final List<_Line> _lines = [_Line(itemId: null)];
  bool _busy = false;

  @override
  void dispose() {
    _invoice.dispose();
    _transport.dispose();
    _discount.dispose();
    _paid.dispose();
    _notes.dispose();
    for (final l in _lines) {
      l.qty.dispose();
      l.price.dispose();
    }
    super.dispose();
  }

  double get _subtotal => _lines.fold(
        0,
        (s, l) =>
            s +
            (double.tryParse(l.qty.text) ?? 0) *
                (double.tryParse(l.price.text) ?? 0),
      );

  double get _total =>
      _subtotal +
      (double.tryParse(_transport.text) ?? 0) -
      (double.tryParse(_discount.text) ?? 0);

  Future<void> _save() async {
    final valid = _lines.where((l) {
      final q = double.tryParse(l.qty.text) ?? 0;
      return l.itemId != null && q > 0;
    }).toList();
    if (valid.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Add at least one item with qty')),
      );
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(repoProvider).createPurchase({
        'invoice_no': _invoice.text.trim().isEmpty ? null : _invoice.text.trim(),
        'supplier_id': _supplierId,
        'purchase_date': DateTime.now().toIso8601String().substring(0, 10),
        'transport': double.tryParse(_transport.text) ?? 0,
        'discount': double.tryParse(_discount.text) ?? 0,
        'amount_paid': double.tryParse(_paid.text) ?? 0,
        'payment_method': _method,
        'notes': _notes.text.trim().isEmpty ? null : _notes.text.trim(),
        'warehouse_id': _warehouseId,
        'items': [
          for (final l in valid)
            {
              'item_id': l.itemId,
              'qty': double.tryParse(l.qty.text) ?? 0,
              'unit_price': double.tryParse(l.price.text) ?? 0,
            },
        ],
      });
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
    final suppliers = ref.watch(suppliersProvider).value ?? const [];
    final items = ref.watch(itemsProvider).value ?? const [];
    final warehouses = ref.watch(warehousesProvider).value ?? const [];

    return AppScaffold(
      title: 'New Purchase',
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          DropdownButtonFormField<String>(
            value: _supplierId,
            decoration: const InputDecoration(labelText: 'Supplier'),
            items: [
              for (final s in suppliers)
                DropdownMenuItem(
                  value: s['id'] as String,
                  child: Text('${s['name'] ?? ''}'),
                ),
            ],
            onChanged: (v) => setState(() => _supplierId = v),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _invoice,
                  decoration:
                      const InputDecoration(labelText: 'Invoice #'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: DropdownButtonFormField<String>(
                  value: _warehouseId,
                  decoration:
                      const InputDecoration(labelText: 'Warehouse'),
                  items: [
                    for (final w in warehouses)
                      DropdownMenuItem(
                        value: w['id'] as String,
                        child: Text('${w['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setState(() => _warehouseId = v),
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),
          const SectionTitle('Items'),
          for (var i = 0; i < _lines.length; i++) _lineTile(items, i),
          TextButton.icon(
            onPressed: () => setState(() => _lines.add(_Line(itemId: null))),
            icon: const Icon(Icons.add),
            label: const Text('Add item row'),
          ),
          const SizedBox(height: 8),
          _moneyField(_transport, 'Transport (Rs.)'),
          _moneyField(_discount, 'Discount (Rs.)'),
          _moneyField(_paid, 'Amount paid now (Rs.)'),
          const SizedBox(height: 8),
          DropdownButtonFormField<String>(
            value: _method,
            decoration: const InputDecoration(labelText: 'Payment method'),
            items: const [
              DropdownMenuItem(value: 'cash', child: Text('Cash')),
              DropdownMenuItem(value: 'bank', child: Text('Bank')),
              DropdownMenuItem(value: 'credit', child: Text('Credit / due')),
            ],
            onChanged: (v) => setState(() => _method = v ?? 'cash'),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: _notes,
            decoration: const InputDecoration(labelText: 'Notes'),
          ),
          const SizedBox(height: 20),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  _totalRow('Subtotal', _subtotal),
                  _totalRow('Transport',
                      double.tryParse(_transport.text) ?? 0),
                  _totalRow('Discount',
                      -(double.tryParse(_discount.text) ?? 0)),
                  const Divider(),
                  _totalRow('Total', _total, bold: true),
                  _totalRow(
                    'Remaining',
                    _total - (double.tryParse(_paid.text) ?? 0),
                    bold: true,
                    color: AppTheme.outStock,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 20),
          ElevatedButton(
            onPressed: _busy ? null : _save,
            child: _busy
                ? const SizedBox(
                    height: 22,
                    width: 22,
                    child: CircularProgressIndicator(
                        strokeWidth: 2, color: Colors.white))
                : const Text('Save Purchase'),
          ),
        ],
      ),
    );
  }

  Widget _moneyField(TextEditingController c, String label) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextField(
        controller: c,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        inputFormatters: [
          FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
        ],
        decoration: InputDecoration(labelText: label),
        onChanged: (_) => setState(() {}),
      ),
    );
  }

  Widget _totalRow(String label, double v,
      {bool bold = false, Color? color}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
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

  Widget _lineTile(List<Map<String, Object?>> items, int i) {
    final l = _lines[i];
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          children: [
            DropdownButtonFormField<String>(
              value: l.itemId,
              decoration: const InputDecoration(labelText: 'Item'),
              items: [
                for (final it in items)
                  DropdownMenuItem(
                    value: it['id'] as String,
                    child: Text(
                      '${it['name'] ?? ''} (${Fmt.qty(it['qty'] as num?)} '
                      '${it['unit_code'] ?? ''} in stock)',
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
              ],
              onChanged: (v) => setState(() => l.itemId = v),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: l.qty,
                    keyboardType: const TextInputType.numberWithOptions(
                        decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                    ],
                    decoration: const InputDecoration(labelText: 'Qty'),
                    onChanged: (_) => setState(() {}),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: l.price,
                    keyboardType: const TextInputType.numberWithOptions(
                        decimal: true),
                    inputFormatters: [
                      FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                    ],
                    decoration:
                        const InputDecoration(labelText: 'Unit price (Rs.)'),
                    onChanged: (_) => setState(() {}),
                  ),
                ),
                IconButton(
                  icon: const Icon(Icons.close),
                  onPressed: _lines.length > 1
                      ? () => setState(() {
                            _lines.removeAt(i);
                            l.qty.dispose();
                            l.price.dispose();
                          })
                      : null,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
