import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth.dart';
import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';
import '../../data/remote/refresh.dart';

class MoreScreen extends ConsumerWidget {
  const MoreScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authProvider).user;
    final role = ref.watch(authProvider).role;

    return TabScaffold(
      index: 4,
      title: 'More',
      body: ListView(
        children: [
          ListTile(
            leading: const CircleAvatar(
              backgroundColor: AppTheme.primary,
              child: Icon(Icons.person, color: Colors.white),
            ),
            title: Text('${user?['full_name'] ?? user?['username'] ?? ''}'),
            subtitle: Text(role),
          ),
          const Divider(),
          _menu(context, Icons.outbox, 'Stock Issues', '/ops/issues'),
          _menu(context, Icons.delete_sweep, 'Wastage', '/ops/wastage'),
          _menu(context, Icons.fact_check, 'Stock Verification',
              '/ops/adjustments'),
          _menu(context, Icons.sync_alt, 'Transfers', '/ops/transfers'),
          _menu(context, Icons.shopping_cart_outlined, 'Shopping List',
              '/ops/shopping'),
          _menu(context, Icons.receipt_long, 'Expenses', '/finance/expenses'),
          _menu(context, Icons.account_balance_wallet_outlined, 'Budgets',
              '/finance/budgets'),
          _menu(context, Icons.local_shipping_outlined, 'Suppliers',
              '/more/suppliers'),
          _menu(context, Icons.bar_chart, 'Reports', '/more/reports'),
          _menu(context, Icons.people_outline, 'Users', '/more/users'),
          _menu(context, Icons.notifications_outlined, 'Notifications',
              '/more/notifications'),
          _menu(context, Icons.history, 'Audit Log', '/more/audit'),
          _menu(context, Icons.sync, 'Sync Queue', '/more/sync'),
          _menu(context, Icons.settings_outlined, 'Settings',
              '/more/settings'),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.logout, color: AppTheme.outStock),
            title: const Text('Logout',
                style: TextStyle(color: AppTheme.outStock)),
            onTap: () async {
              await logout(ref);
              if (context.mounted) context.go('/login');
            },
          ),
        ],
      ),
    );
  }

  Widget _menu(BuildContext context, IconData icon, String label, String path) {
    return ListTile(
      leading: Icon(icon, color: AppTheme.primary),
      title: Text(label),
      trailing: const Icon(Icons.chevron_right),
      onTap: () => context.push(path),
    );
  }
}

// ================================================================ SUPPLIERS

class SuppliersScreen extends ConsumerWidget {
  const SuppliersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final suppliers = ref.watch(suppliersProvider);

    return AppScaffold(
      title: 'Suppliers',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _addSupplier(context, ref),
        icon: const Icon(Icons.add),
        label: const Text('Add supplier'),
      ),
      body: suppliers.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
        data: (rows) {
          if (rows.isEmpty) {
            return const EmptyState(message: 'No suppliers yet');
          }
          return RefreshIndicator(
            onRefresh: () => ref.read(refresherProvider).core(),
            child: ListView.builder(
              itemCount: rows.length,
              itemBuilder: (_, i) {
                final s = rows[i];
                return Card(
                  margin: const EdgeInsets.symmetric(
                      horizontal: 16, vertical: 4),
                  child: ListTile(
                    leading: const Icon(Icons.local_shipping_outlined,
                        color: AppTheme.primary),
                    title: Text('${s['name'] ?? ''}'),
                    subtitle: Text(
                      '${s['phone'] ?? ''} ${s['address'] ?? ''}'.trim(),
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () =>
                        context.push('/more/suppliers/${s['id']}'),
                  ),
                );
              },
            ),
          );
        },
      ),
    );
  }

  Future<void> _addSupplier(BuildContext context, WidgetRef ref) async {
    final name = TextEditingController();
    final phone = TextEditingController();
    final address = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New supplier'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: name,
              decoration:
                  const InputDecoration(labelText: 'Name *'),
            ),
            TextField(
              controller: phone,
              decoration: const InputDecoration(labelText: 'Phone'),
              keyboardType: TextInputType.phone,
            ),
            TextField(
              controller: address,
              decoration: const InputDecoration(labelText: 'Address'),
            ),
          ],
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
    if (ok != true || name.text.trim().isEmpty) return;
    await ref.read(repoProvider).createSupplier(
          name: name.text.trim(),
          phone: phone.text.trim().isEmpty ? null : phone.text.trim(),
          address: address.text.trim().isEmpty ? null : address.text.trim(),
        );
  }
}

class SupplierDetailScreen extends ConsumerWidget {
  const SupplierDetailScreen({super.key, required this.id});
  final String id;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return AppScaffold(
      title: 'Supplier',
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('suppliers', where: 'id = ?', vars: [id]),
        builder: (context, snap) {
          final s = snap.data?.isNotEmpty == true ? snap.data!.first : null;
          if (s == null) {
            return const EmptyState(message: 'Supplier not found');
          }
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Card(
                child: ListTile(
                  leading: const Icon(Icons.local_shipping_outlined,
                      color: AppTheme.primary, size: 32),
                  title: Text('${s['name'] ?? ''}',
                      style: const TextStyle(
                          fontSize: 18, fontWeight: FontWeight.bold)),
                  subtitle: Text(
                    '${s['phone'] ?? ''}\n${s['address'] ?? ''}',
                  ),
                  isThreeLine: true,
                ),
              ),
              const SectionTitle('Balance'),
              _SupplierBalance(db: db, supplierId: id),
              const SectionTitle('Purchases'),
              _SupplierPurchases(db: db, supplierId: id),
            ],
          );
        },
      ),
    );
  }
}

class _SupplierBalance extends StatelessWidget {
  const _SupplierBalance({required this.db, required this.supplierId});
  final Db db;
  final String supplierId;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watchSql(
        'SELECT COALESCE(SUM(total),0) AS billed, '
        'COALESCE(SUM(amount_paid),0) AS paid FROM purchases '
        'WHERE supplier_id = ?',
        [supplierId],
      ),
      builder: (context, snap) {
        final r = snap.data?.isNotEmpty == true ? snap.data!.first : null;
        final billed = (r?['billed'] as num?)?.toDouble() ?? 0;
        final paid = (r?['paid'] as num?)?.toDouble() ?? 0;
        return Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              children: [
                _line('Total billed', billed),
                _line('Total paid', paid),
                const Divider(),
                _line('Balance due', billed - paid,
                    bold: true,
                    color: billed - paid > 0.01
                        ? AppTheme.outStock
                        : AppTheme.primary),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _line(String label, double v,
      {bool bold = false, Color? color}) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label,
              style: TextStyle(
                  fontWeight: bold ? FontWeight.bold : FontWeight.normal)),
          Text(Fmt.money(v),
              style: TextStyle(
                  fontWeight: bold ? FontWeight.bold : FontWeight.normal,
                  color: color)),
        ],
      ),
    );
  }
}

class _SupplierPurchases extends StatelessWidget {
  const _SupplierPurchases({required this.db, required this.supplierId});
  final Db db;
  final String supplierId;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch('purchases',
          where: 'supplier_id = ?',
          vars: [supplierId],
          orderBy: 'purchase_date DESC'),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        if (rows.isEmpty) {
          return const Padding(
            padding: EdgeInsets.all(24),
            child: Center(child: Text('No purchases')),
          );
        }
        return Card(
          child: Column(
            children: [
              for (final p in rows)
                ListTile(
                  dense: true,
                  title: Text(Fmt.date(p['purchase_date'] as String?)),
                  subtitle: Text('Invoice ${p['invoice_no'] ?? '—'}'),
                  trailing: Text(Fmt.money(
                      (p['total'] as num?)?.toDouble())),
                ),
            ],
          ),
        );
      },
    );
  }
}

// ================================================================= REPORTS

class ReportsScreen extends ConsumerWidget {
  const ReportsScreen({super.key});

  static const _reports = [
    ('Daily register', '/reports/daily-register'),
    ('Meal analytics', '/reports/meal-analytics'),
    ('Expenses', '/reports/expenses'),
    ('Wastage', '/reports/wastage'),
    ('Supplier balances', '/reports/supplier-balances'),
    ('Stock audit', '/reports/stock-audit'),
    ('Price history', '/reports/price-history'),
  ];

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return AppScaffold(
      title: 'Reports',
      body: ListView(
        children: [
          for (final r in _reports)
            Card(
              margin: const EdgeInsets.symmetric(
                  horizontal: 16, vertical: 4),
              child: ListTile(
                leading: const Icon(Icons.assessment_outlined,
                    color: AppTheme.primary),
                title: Text(r.$1),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => _openReport(context, r.$1),
              ),
            ),
        ],
      ),
    );
  }

  void _openReport(BuildContext context, String name) {
    // Reports are simple tables rendered from local Drift data.
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SizedBox(
        height: MediaQuery.of(ctx).size.height * 0.8,
        child: _ReportSheet(title: name),
      ),
    );
  }
}

class _ReportSheet extends ConsumerWidget {
  const _ReportSheet({required this.title});
  final String title;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        children: [
          Text(title,
              style: const TextStyle(
                  fontSize: 18, fontWeight: FontWeight.bold)),
          const SizedBox(height: 12),
          Expanded(child: _body(db)),
        ],
      ),
    );
  }

  Widget _body(Db db) {
    switch (title) {
      case 'Daily register':
        return _dailyRegister(db);
      case 'Meal analytics':
        return _mealAnalytics(db);
      case 'Expenses':
        return _expenses(db);
      case 'Wastage':
        return _wastage(db);
      case 'Supplier balances':
        return _supplierBalances(db);
      case 'Stock audit':
        return _stockAudit(db);
      case 'Price history':
        return _priceHistory(db);
      default:
        return const Center(child: Text('Unknown report'));
    }
  }

  Widget _table(List<String> cols, List<List<String>> rows) {
    return DataTableCard(columns: cols, rows: rows);
  }

  Widget _dailyRegister(Db db) {
    final today = DateTime.now().toIso8601String().substring(0, 10);
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watchSql(
        'SELECT meal_type, COUNT(*) AS meals, '
        'COALESCE(SUM(COALESCE(actual_servings,planned_servings)),0) AS served '
        'FROM meals WHERE meal_date = ? GROUP BY meal_type',
        [today],
      ),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        return _table(
          const ['Meal', 'Meals', 'Served'],
          [
            for (final r in rows)
              [
                '${r['meal_type'] ?? ''}',
                '${r['meals'] ?? 0}',
                Fmt.qty(r['served'] as num?),
              ],
          ],
        );
      },
    );
  }

  Widget _mealAnalytics(Db db) {
    final month = DateTime.now().toIso8601String().substring(0, 7);
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watchSql(
        'SELECT COUNT(*) AS meals, '
        'COALESCE(SUM(COALESCE(actual_servings,planned_servings)),0) AS served, '
        'COALESCE(SUM(cooking_expense),0) AS cost '
        'FROM meals WHERE substr(meal_date,1,7) = ?',
        [month],
      ),
      builder: (context, snap) {
        final r = snap.data?.isNotEmpty == true ? snap.data!.first : null;
        return _table(
          const ['Month', 'Meals', 'Served', 'Cooking cost'],
          [
            [
              month,
              '${r?['meals'] ?? 0}',
              Fmt.qty(r?['served'] as num?),
              Fmt.money((r?['cost'] as num?)?.toDouble()),
            ],
          ],
        );
      },
    );
  }

  Widget _expenses(Db db) {
    final month = DateTime.now().toIso8601String().substring(0, 7);
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watchSql(
        'SELECT description, amount, expense_date FROM expenses '
        'WHERE substr(expense_date,1,7) = ? ORDER BY expense_date DESC',
        [month],
      ),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        return _table(
          const ['Date', 'Description', 'Amount'],
          [
            for (final r in rows)
              [
                Fmt.date(r['expense_date'] as String?),
                '${r['description'] ?? ''}',
                Fmt.money((r['amount'] as num?)?.toDouble()),
              ],
          ],
        );
      },
    );
  }

  Widget _wastage(Db db) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch('wastage', orderBy: 'wastage_date DESC'),
      builder: (context, snap) {
        final rows = (snap.data ?? const []).take(100).toList();
        return _table(
          const ['Date', 'Item', 'Qty', 'Reason'],
          [
            for (final r in rows)
              [
                Fmt.date(r['wastage_date'] as String?),
                '${r['item_id'] ?? ''}',
                Fmt.qty(r['qty'] as num?),
                '${r['reason'] ?? ''}',
              ],
          ],
        );
      },
    );
  }

  Widget _supplierBalances(Db db) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watchSql(
        'SELECT s.name, '
        'COALESCE(SUM(p.total),0) AS billed, '
        'COALESCE(SUM(p.amount_paid),0) AS paid '
        'FROM suppliers s LEFT JOIN purchases p ON p.supplier_id = s.id '
        'GROUP BY s.id ORDER BY billed - paid DESC',
      ),
      builder: (context, snap) {
        final rows = snap.data ?? const [];
        return _table(
          const ['Supplier', 'Billed', 'Paid', 'Due'],
          [
            for (final r in rows)
              [
                '${r['name'] ?? ''}',
                Fmt.money((r['billed'] as num?)?.toDouble()),
                Fmt.money((r['paid'] as num?)?.toDouble()),
                Fmt.money(((r['billed'] as num?)?.toDouble() ?? 0) -
                    ((r['paid'] as num?)?.toDouble() ?? 0)),
              ],
          ],
        );
      },
    );
  }

  Widget _stockAudit(Db db) {
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch('stock_adjustments', orderBy: 'created_at DESC'),
      builder: (context, snap) {
        final rows = (snap.data ?? const []).take(100).toList();
        return _table(
          const ['Item', 'Actual qty', 'Status', 'Date'],
          [
            for (final r in rows)
              [
                '${r['item_id'] ?? ''}',
                Fmt.qty(r['actual_qty'] as num?),
                '${r['status'] ?? ''}',
                Fmt.dateTime(r['created_at'] as String?),
              ],
          ],
        );
      },
    );
  }

  Widget _priceHistory(Db db) {
    return const Padding(
      padding: EdgeInsets.all(24),
      child: Center(
        child: Text(
          'Open an item to see its purchase price history '
          '(available when online).',
          textAlign: TextAlign.center,
        ),
      ),
    );
  }
}
