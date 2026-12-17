import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

import '../../core/api.dart';
import '../../core/auth.dart';
import '../../core/data_providers.dart';
import '../../core/format.dart';
import '../../core/sync.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/remote/report_api.dart';
import '../../data/remote/refresh.dart';

final _periodProvider = StateProvider<String>((ref) => 'daily');

/// Dashboard stats: tries GET /api/dashboard when online, otherwise (and on
/// error) computes the same figures from Drift.
final dashboardProvider =
    FutureProvider.family<Map<String, dynamic>, String>((ref, period) async {
  final db = ref.watch(dbHelperProvider);
  if (ref.watch(syncStatusProvider).online) {
    try {
      final res = await ReportApi(ref.watch(apiServiceProvider))
          .dashboard(period);
      // Merge API numbers over local ones where recognizable.
      final local = await _localStats(db);
      return {...local, ..._pickApi(res)};
    } catch (_) {/* fall through to local */}
  }
  return _localStats(db);
});

Map<String, dynamic> _pickApi(Map<String, dynamic> res) {
  Map<String, dynamic> out = {};
  void pick(List<String> keys, String target) {
    for (final k in keys) {
      final v = res[k];
      if (v is num) {
        out[target] = v.toDouble();
        return;
      }
      if (v is Map) {
        for (final kk in const ['value', 'total', 'amount']) {
          final vv = v[kk];
          if (vv is num) {
            out[target] = vv.toDouble();
            return;
          }
        }
      }
    }
  }

  pick(const ['stock_value', 'stockValue', 'inventory_value'], 'stock_value');
  pick(const ['today_meal_cost', 'meal_cost', 'today_cost'], 'today_meal_cost');
  pick(const ['monthly_spend', 'month_spend', 'spend'], 'monthly_spend');
  pick(const ['item_count', 'items'], 'item_count');
  pick(const ['low_stock', 'low_stock_count'], 'low_stock');
  pick(const ['people_served', 'servings', 'guests'], 'people_served');
  pick(const ['pending_payments', 'payables'], 'pending_payments');
  return out;
}

Future<Map<String, dynamic>> _localStats(Db db) async {
  final today = DateFormat('yyyy-MM-dd').format(DateTime.now());
  final month = today.substring(0, 7);
  final stockValue = await db.scalarNum(
      'SELECT COALESCE(SUM(qty*avg_cost),0) FROM stock_balances');
  final itemCount =
      (await db.scalarNum("SELECT COUNT(*) FROM items WHERE is_active = 1"))
          .toInt();
  final todayMealCost = await db.scalarNum(
    'SELECT COALESCE(SUM(mc.qty * COALESCE('
    '(SELECT sb.avg_cost FROM stock_balances sb WHERE sb.item_id = mc.item_id '
    'ORDER BY sb.qty DESC LIMIT 1),0)),0) '
    'FROM meal_consumptions mc JOIN meals m ON m.id = mc.meal_id '
    'WHERE m.meal_date = ?',
    [today],
  );
  final monthStart = '$month-01';
  final purchases = await db.scalarNum(
    'SELECT COALESCE(SUM(total),0) FROM purchases WHERE purchase_date >= ?',
    [monthStart],
  );
  final expenses = await db.scalarNum(
    'SELECT COALESCE(SUM(amount),0) FROM expenses WHERE expense_date >= ?',
    [monthStart],
  );
  final peopleServed = await db.scalarNum(
    'SELECT COALESCE(SUM(COALESCE(actual_servings, planned_servings)),0) '
    'FROM meals WHERE meal_date >= ?',
    [monthStart],
  );
  final pending = await db.scalarNum(
    "SELECT COALESCE(SUM(total - amount_paid),0) FROM purchases "
    "WHERE status != 'cancelled'",
  );
  // low stock count
  final lowRows = await db.query(
    'SELECT i.min_stock, COALESCE((SELECT SUM(qty) FROM stock_balances b '
    'WHERE b.item_id = i.id),0) AS qty FROM items i WHERE i.is_active = 1',
  );
  var low = 0;
  for (final r in lowRows) {
    final q = (r['qty'] as num?)?.toDouble() ?? 0;
    final min = (r['min_stock'] as num?)?.toDouble() ?? 0;
    if (q <= min) low++;
  }
  return {
    'stock_value': stockValue,
    'today_meal_cost': todayMealCost,
    'monthly_spend': purchases + expenses,
    'item_count': itemCount.toDouble(),
    'low_stock': low.toDouble(),
    'people_served': peopleServed,
    'pending_payments': pending,
  };
}

class HomeScreen extends ConsumerWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final period = ref.watch(_periodProvider);
    final stats = ref.watch(dashboardProvider(period));
    final user = ref.watch(authProvider).user;
    final items = ref.watch(itemsProvider).value ?? const [];
    final low = ref.watch(lowStockProvider).value ?? const [];
    final name = (user?['full_name'] ?? user?['username'] ?? 'there') as String;

    // Today's meals from local DB.
    final today = DateFormat('yyyy-MM-dd').format(DateTime.now());

    return TabScaffold(
      index: 0,
      title: 'Mess Manager',
      actions: [
        IconButton(
          icon: const Icon(Icons.notifications_outlined),
          onPressed: () => context.push('/more/notifications'),
        ),
      ],
      body: RefreshIndicator(
        onRefresh: () async {
          await ref.read(refresherProvider).core();
          ref.invalidate(dashboardProvider(period));
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text('Assalam-o-Alaikum, $name',
                style: Theme.of(context).textTheme.titleLarge),
            Text(Fmt.today(),
                style: TextStyle(color: Colors.grey.shade600)),
            const SizedBox(height: 12),
            // Period toggle
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'daily', label: Text('Daily')),
                ButtonSegment(value: 'weekly', label: Text('Weekly')),
                ButtonSegment(value: 'monthly', label: Text('Monthly')),
              ],
              selected: {period},
              onSelectionChanged: (s) =>
                  ref.read(_periodProvider.notifier).state = s.first,
            ),
            const SizedBox(height: 16),
            stats.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (_, __) => const SizedBox.shrink(),
              data: (d) => _StatsGrid(stats: d),
            ),
            const SectionTitle('Quick actions'),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 2.4,
              children: [
                _QuickAction(
                  icon: Icons.move_to_inbox,
                  label: 'Receive Stock',
                  onTap: () => context.push('/items/new'),
                ),
                _QuickAction(
                  icon: Icons.soup_kitchen,
                  label: 'Cook Meal',
                  onTap: () => context.push('/meals/prepare'),
                ),
                _QuickAction(
                  icon: Icons.outbox,
                  label: 'Issue Stock',
                  onTap: () => context.push('/ops/issues'),
                ),
                _QuickAction(
                  icon: Icons.receipt_long,
                  label: 'Add Expense',
                  onTap: () => context.push('/finance/expenses'),
                ),
              ],
            ),
            const SectionTitle("Today's meals"),
            _TodayMeals(date: today),
            const SectionTitle('Stock alerts'),
            if (low.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(horizontal: 16),
                child: Text('All stock levels OK'),
              )
            else
              for (final i in low.take(5))
                _AlertTile(item: i),
            if (items.isEmpty)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(
                  child: Text('No items yet — add stock to get started'),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _StatsGrid extends StatelessWidget {
  const _StatsGrid({required this.stats});
  final Map<String, dynamic> stats;

  double _n(String k) => (stats[k] as num?)?.toDouble() ?? 0;

  @override
  Widget build(BuildContext context) {
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: 1.5,
      children: [
        StatCard(
          label: 'Stock value',
          value: Fmt.money(_n('stock_value')),
          icon: Icons.warehouse_outlined,
        ),
        StatCard(
          label: 'Today meal cost',
          value: Fmt.money(_n('today_meal_cost')),
          icon: Icons.restaurant,
        ),
        StatCard(
          label: 'Monthly spend',
          value: Fmt.money(_n('monthly_spend')),
          icon: Icons.payments_outlined,
        ),
        StatCard(
          label: 'Items',
          value: _n('item_count').toStringAsFixed(0),
          icon: Icons.inventory,
        ),
        StatCard(
          label: 'Low stock',
          value: _n('low_stock').toStringAsFixed(0),
          icon: Icons.warning_amber,
          color: AppTheme.lowStock,
        ),
        StatCard(
          label: 'People served',
          value: _n('people_served').toStringAsFixed(0),
          icon: Icons.groups,
        ),
        StatCard(
          label: 'Pending payments',
          value: Fmt.money(_n('pending_payments')),
          icon: Icons.account_balance_wallet_outlined,
          color: AppTheme.outStock,
        ),
      ],
    );
  }
}

class _QuickAction extends StatelessWidget {
  const _QuickAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              Icon(icon, color: AppTheme.primary),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  label,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              const Icon(Icons.chevron_right, color: Colors.grey),
            ],
          ),
        ),
      ),
    );
  }
}

class _TodayMeals extends ConsumerWidget {
  const _TodayMeals({required this.date});
  final String date;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return StreamBuilder<List<Map<String, Object?>>>(
      stream: db.watch(
        'meals',
        where: 'meal_date = ?',
        vars: [date],
      ),
      builder: (context, snap) {
        final meals = snap.data ?? const [];
        if (meals.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(horizontal: 16),
            child: Text('No meals planned today'),
          );
        }
        return Column(
          children: [
            for (final m in meals)
              Card(
                margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: ListTile(
                  leading: const Icon(Icons.restaurant_menu,
                      color: AppTheme.primary),
                  title: Text('${m['name'] ?? 'Meal'}'),
                  subtitle: Text(
                    '${m['meal_type'] ?? ''} · '
                    '${Fmt.qty((m['actual_servings'] ?? m['planned_servings']) as num?)} servings',
                  ),
                  trailing: Text(
                    '${m['status'] ?? ''}',
                    style: TextStyle(
                      color: m['status'] == 'completed'
                          ? AppTheme.primary
                          : Colors.grey.shade600,
                    ),
                  ),
                  onTap: () => context.push('/meals/${m['id']}'),
                ),
              ),
          ],
        );
      },
    );
  }
}

class _AlertTile extends StatelessWidget {
  const _AlertTile({required this.item});
  final Map<String, Object?> item;

  @override
  Widget build(BuildContext context) {
    final out = item['stock_status'] == 'out';
    return Card(
      margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: ListTile(
        leading: Icon(
          out ? Icons.error : Icons.warning_amber,
          color: out ? AppTheme.outStock : AppTheme.lowStock,
        ),
        title: Text('${item['name']}'),
        subtitle: Text(
          'Qty ${Fmt.qty(item['qty'] as num?)} ${item['unit_code'] ?? ''} · '
          'min ${Fmt.qty(item['min_stock'] as num?)}',
        ),
        trailing: Text(
          out ? 'OUT' : 'LOW',
          style: TextStyle(
            color: out ? AppTheme.outStock : AppTheme.lowStock,
            fontWeight: FontWeight.bold,
          ),
        ),
        onTap: () => context.push('/items/${item['id']}'),
      ),
    );
  }
}
