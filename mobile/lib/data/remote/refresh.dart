import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api.dart';
import '../../core/sync.dart';
import '../local/db_helpers.dart';
import 'catalog_api.dart';
import 'finance_api.dart';
import 'meal_api.dart';
import 'ops_api.dart';
import 'purchase_api.dart';

/// Pull fresh rows from the API and upsert them into Drift.
/// All functions are no-ops when offline and swallow errors (local data
/// remains usable).
class Refresher {
  Refresher(this.ref);
  final Ref ref;

  ApiService get _api => ref.read(apiServiceProvider);
  Db get _db => ref.read(dbHelperProvider);

  bool get online => ref.read(syncStatusProvider).online;

  /// API list endpoints sometimes return a bare list, sometimes
  /// {data|items|rows: [...]}. Normalize to a list of row maps.
  static List<Map<String, dynamic>> rowsOf(dynamic res) {
    if (res is List) {
      return [for (final r in res) Map<String, dynamic>.from(r as Map)];
    }
    if (res is Map) {
      for (final key in const ['data', 'items', 'rows', 'results']) {
        final v = res[key];
        if (v is List) {
          return [for (final r in v) Map<String, dynamic>.from(r as Map)];
        }
      }
    }
    return const [];
  }

  Future<void> _store(String table, Future<dynamic> call) async {
    if (!online) return;
    try {
      final res = await call;
      await _db.upsertRows(table, rowsOf(res));
    } catch (_) {/* offline / server error — keep local data */}
  }

  Future<void> core() async {
    if (!online) return;
    final cat = CatalogApi(_api);
    final pur = PurchaseApi(_api);
    try {
      await _db.upsertRows('units', rowsOf(await cat.units()));
      await _db.upsertRows('categories', rowsOf(await cat.categories()));
      await _db.upsertRows('warehouses', rowsOf(await cat.warehouses()));
      await _db.upsertRows('suppliers', rowsOf(await pur.suppliers()));
      await _db.upsertRows('items', rowsOf(await cat.items()));
    } catch (_) {}
  }

  Future<void> purchases() =>
      _store('purchases', PurchaseApi(_api).purchases());

  Future<void> purchaseDetail(String id) async {
    if (!online) return;
    try {
      final res = await PurchaseApi(_api).purchase(id);
      final purchase = res['purchase'];
      if (purchase is Map) await _db.upsert('purchases', Map<String, dynamic>.from(purchase));
      await _db.upsertRows('purchase_items', rowsOf(res['items']));
      await _db.upsertRows('supplier_payments', rowsOf(res['payments']));
    } catch (_) {}
  }

  Future<void> meals() => _store('meals', MealApi(_api).meals());

  Future<void> mealPlans() => _store('meal_plans', MealApi(_api).mealPlans());

  Future<void> recipes() => _store('recipes', MealApi(_api).recipes());

  Future<void> recipeIngredients(String recipeId) async {
    if (!online) return;
    try {
      final res = await MealApi(_api).recipes();
      for (final r in rowsOf(res)) {
        if (r['id'] == recipeId && r['ingredients'] is List) {
          await _db.upsertRows(
            'recipe_ingredients',
            rowsOf({'items': r['ingredients']}),
          );
        }
      }
    } catch (_) {}
  }

  Future<void> expenses() =>
      _store('expenses', FinanceApi(_api).expenses());

  Future<void> budgets() => _store('budgets', FinanceApi(_api).budgets());

  Future<void> issues() => _store('stock_issues', OpsApi(_api).issues());

  Future<void> wastage() => _store('wastage', OpsApi(_api).wastage());

  Future<void> adjustments() =>
      _store('stock_adjustments', OpsApi(_api).adjustments());

  Future<void> transfers() => _store('stock_transfers', OpsApi(_api).transfers());

  Future<void> notifications() async {
    if (!online) return;
    try {
      final nres = await _api.get('/notifications');
      await _db.upsertRows('notifications', rowsOf(nres));
    } catch (_) {}
  }

  Future<void> users() async {
    if (!online) return;
    try {
      final res = await _api.get('/users');
      await _db.upsertRows('users', rowsOf(res));
    } catch (_) {}
  }

  Future<void> movements({String? itemId}) async {
    if (!online) return;
    try {
      final res = await _api.get('/stock/movements',
          query: {'item_id': itemId, 'limit': 200});
      await _db.upsertRows('stock_movements', rowsOf(res));
    } catch (_) {}
  }
}

final refresherProvider = Provider<Refresher>((ref) => Refresher(ref));
