import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../core/api.dart';
import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/sync.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';
import '../../data/remote/finance_api.dart';
import '../../data/remote/refresh.dart';

// ================================================================ EXPENSES

class ExpensesScreen extends ConsumerWidget {
  const ExpensesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final categories = ref.watch(categoriesProvider).value ?? const [];
    final expCats = categories
        .where((c) => (c['type'] as String? ?? 'expense') == 'expense')
        .toList();

    String catName(String? id) {
      for (final c in expCats) {
        if (c['id'] == id) return '${c['name'] ?? ''}';
      }
      return 'General';
    }

    return AppScaffold(
      title: 'Expenses',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _addExpense(context, ref, expCats),
        icon: const Icon(Icons.add),
        label: const Text('Add expense'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('expenses', orderBy: 'expense_date DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No expenses yet');
          }
          final month =
              DateFormat('yyyy-MM').format(DateTime.now());
          var monthTotal = 0.0;
          for (final r in rows) {
            final d = '${r['expense_date'] ?? ''}';
            if (d.startsWith(month)) {
              monthTotal += (r['amount'] as num?)?.toDouble() ?? 0;
            }
          }
          return Column(
            children: [
              Card(
                margin: const EdgeInsets.all(16),
                child: ListTile(
                  leading: const Icon(Icons.calendar_month,
                      color: AppTheme.primary),
                  title: const Text('This month'),
                  trailing: Text(
                    Fmt.money(monthTotal),
                    style: const TextStyle(
                        fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                ),
              ),
              Expanded(
                child: RefreshIndicator(
                  onRefresh: () => ref.read(refresherProvider).expenses(),
                  child: ListView.builder(
                    itemCount: rows.length,
                    itemBuilder: (_, i) {
                      final r = rows[i];
                      return Card(
                        margin: const EdgeInsets.symmetric(
                            horizontal: 16, vertical: 4),
                        child: ListTile(
                          leading: const Icon(Icons.receipt_long,
                              color: AppTheme.primary),
                          title: Text(catName(r['category_id'] as String?)),
                          subtitle: Text(
                            '${r['description'] ?? ''} · '
                            '${r['method'] ?? ''} · '
                            '${Fmt.date(r['expense_date'] as String?)}',
                          ),
                          trailing: Text(
                            Fmt.money((r['amount'] as num?)?.toDouble()),
                            style: const TextStyle(
                                fontWeight: FontWeight.bold),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _addExpense(
      BuildContext context,
      WidgetRef ref,
      List<Map<String, Object?>> cats) async {
    final amountCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    String? catId;
    String method = 'cash';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('Add expense'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: amountCtrl,
                  keyboardType: const TextInputType.numberWithOptions(
                      decimal: true),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                  ],
                  decoration:
                      const InputDecoration(labelText: 'Amount (Rs.) *'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: catId,
                  decoration: const InputDecoration(labelText: 'Category'),
                  items: [
                    for (final c in cats)
                      DropdownMenuItem(
                        value: c['id'] as String,
                        child: Text('${c['name'] ?? ''}'),
                      ),
                  ],
                  onChanged: (v) => setD(() => catId = v),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: descCtrl,
                  decoration:
                      const InputDecoration(labelText: 'Description'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: method,
                  decoration:
                      const InputDecoration(labelText: 'Method'),
                  items: const [
                    DropdownMenuItem(value: 'cash', child: Text('Cash')),
                    DropdownMenuItem(value: 'bank', child: Text('Bank')),
                    DropdownMenuItem(
                        value: 'mobile', child: Text('Mobile wallet')),
                  ],
                  onChanged: (v) => setD(() => method = v ?? 'cash'),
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
    final amount = double.tryParse(amountCtrl.text) ?? 0;
    if (amount <= 0) return;
    await ref.read(repoProvider).createExpense({
      'category_id': catId,
      'amount': amount,
      'expense_date': DateTime.now().toIso8601String().substring(0, 10),
      'method': method,
      'description':
          descCtrl.text.trim().isEmpty ? null : descCtrl.text.trim(),
    });
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Expense added')));
    }
  }
}

// ================================================================ BUDGETS

class BudgetsScreen extends ConsumerWidget {
  const BudgetsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    final month = DateFormat('yyyy-MM').format(DateTime.now());

    return AppScaffold(
      title: 'Budgets',
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _BudgetCard(db: db, month: month),
          const SectionTitle('Budget history'),
          StreamBuilder<List<Map<String, Object?>>>(
            stream: db.watch('budgets', orderBy: 'month DESC'),
            builder: (context, snap) {
              final rows = snap.data ?? const [];
              if (rows.isEmpty) {
                return const Padding(
                  padding: EdgeInsets.all(24),
                  child: Center(child: Text('No budgets set')),
                );
              }
              return Card(
                child: Column(
                  children: [
                    for (final r in rows)
                      ListTile(
                        title: Text(_monthName('${r['month']}')),
                        trailing: Text(
                          Fmt.money((r['amount'] as num?)?.toDouble()),
                          style: const TextStyle(
                              fontWeight: FontWeight.bold),
                        ),
                      ),
                  ],
                ),
              );
            },
          ),
        ],
      ),
    );
  }

  String _monthName(String ym) {
    try {
      final parts = ym.split('-');
      final dt = DateTime(int.parse(parts[0]), int.parse(parts[1]));
      return DateFormat('MMMM yyyy').format(dt);
    } catch (_) {
      return ym;
    }
  }
}

class _BudgetCard extends ConsumerWidget {
  const _BudgetCard({required this.db, required this.month});

  final Db db;
  final String month;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch('budgets', where: 'month = ?', vars: [month]),
      builder: (context, snap) {
        final budget =
            snap.data != null && snap.data!.isNotEmpty ? snap.data!.first : null;
        return FutureBuilder<double>(
          future: _monthSpend(db, month),
          builder: (context, spendSnap) {
            final spend = spendSnap.data ?? 0;
            final amount =
                (budget?['amount'] as num?)?.toDouble() ?? 0;
            final pct = amount > 0 ? (spend / amount * 100) : 0.0;
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(_monthLabel(month),
                        style: const TextStyle(
                            fontSize: 16, fontWeight: FontWeight.bold)),
                    const SizedBox(height: 12),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text('Spent: ${Fmt.money(spend)}'),
                        Text('Budget: ${Fmt.money(amount)}'),
                      ],
                    ),
                    const SizedBox(height: 8),
                    LinearProgressIndicator(
                      value: amount > 0 ? (pct / 100).clamp(0, 1) : 0,
                      color: pct > 100
                          ? AppTheme.outStock
                          : pct > 80
                              ? AppTheme.lowStock
                              : AppTheme.primary,
                      backgroundColor: Colors.grey.shade200,
                      minHeight: 8,
                      borderRadius: BorderRadius.circular(4),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      amount > 0
                          ? '${pct.toStringAsFixed(0)}% used · '
                              '${Fmt.money(amount - spend)} left'
                          : 'No budget set for this month',
                      style: TextStyle(
                        fontSize: 12,
                        color: Colors.grey.shade600,
                      ),
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () => _setBudget(context, ref),
                        icon: const Icon(Icons.edit),
                        label: Text(
                            amount > 0 ? 'Change budget' : 'Set budget'),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  String _monthLabel(String ym) {
    try {
      final parts = ym.split('-');
      return DateFormat('MMMM yyyy')
          .format(DateTime(int.parse(parts[0]), int.parse(parts[1])));
    } catch (_) {
      return ym;
    }
  }

  Future<double> _monthSpend(Db db, String month) async {
    final purchases = await db.scalarNum(
      'SELECT COALESCE(SUM(total),0) FROM purchases '
      "WHERE substr(purchase_date,1,7) = ?",
      [month],
    );
    final expenses = await db.scalarNum(
      'SELECT COALESCE(SUM(amount),0) FROM expenses '
      "WHERE substr(expense_date,1,7) = ?",
      [month],
    );
    final meals = await db.scalarNum(
      'SELECT COALESCE(SUM(cooking_expense),0) FROM meals '
      "WHERE substr(meal_date,1,7) = ?",
      [month],
    );
    return purchases + expenses + meals;
  }

  Future<void> _setBudget(BuildContext context, WidgetRef ref) async {
    final ctrl = TextEditingController();
    final online = ref.read(syncStatusProvider).online;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Budget for ${_monthLabel(month)}'),
        content: TextField(
          controller: ctrl,
          keyboardType:
              const TextInputType.numberWithOptions(decimal: true),
          inputFormatters: [
            FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
          ],
          decoration: const InputDecoration(labelText: 'Amount (Rs.)'),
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
    );
    if (ok != true) return;
    final amount = double.tryParse(ctrl.text) ?? 0;
    if (amount <= 0) return;
    // Budgets aren't in the sync op list — PUT directly when online,
    // otherwise store locally only.
    if (online) {
      try {
        await FinanceApi(ref.read(apiServiceProvider))
            .putBudget(month, amount);
      } catch (_) {/* fall back to local */}
    }
    await ref.read(repoProvider).putBudget(month, amount);
    if (context.mounted) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Budget saved')));
    }
  }
}
