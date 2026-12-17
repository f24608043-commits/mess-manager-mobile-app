import '../local/db_helpers.dart';

/// Offline-first write operations. Every function:
///   1. inserts/updates local Drift rows,
///   2. applies local stock math where relevant,
///   3. enqueues a sync op for POST /api/sync/push.
///
/// The server remains authoritative; ids are client-generated UUIDs so the
/// creates are idempotent.
class Repo {
  Repo(this.db);
  final Db db;

  // ------------------------------------------------------------------ items

  Future<String> createItem({
    required String name,
    String? nameUr,
    String? categoryId,
    String? unitId,
    double minStock = 0,
    String? storageLocation,
    String? warehouseId,
    bool tracksExpiry = false,
    double openingQty = 0,
    double openingCost = 0,
  }) async {
    final id = newId();
    await db.upsert('items', {
      'id': id,
      'name': name,
      'name_ur': nameUr,
      'category_id': categoryId,
      'unit_id': unitId,
      'min_stock': minStock,
      'storage_location': storageLocation,
      'warehouse_id': warehouseId,
      'tracks_expiry': tracksExpiry,
      'is_active': true,
      'created_at': nowIso(),
    });
    if (openingQty > 0) {
      await db.applyMovement(
        itemId: id,
        qty: openingQty,
        warehouseId: warehouseId,
        unitCost: openingCost > 0 ? openingCost : null,
        type: 'opening',
        refType: 'item',
        refId: id,
        note: 'Opening stock',
      );
    }
    await db.enqueue('item.create', {
      'id': id,
      'name': name,
      'name_ur': nameUr,
      'category_id': categoryId,
      'unit_id': unitId,
      'min_stock': minStock,
      'storage_location': storageLocation,
      'warehouse_id': warehouseId,
      'tracks_expiry': tracksExpiry,
    });
    return id;
  }

  // -------------------------------------------------------------- suppliers

  Future<String> createSupplier({
    required String name,
    String? phone,
    String? address,
    String? notes,
  }) async {
    final id = newId();
    await db.upsert('suppliers', {
      'id': id,
      'name': name,
      'phone': phone,
      'address': address,
      'notes': notes,
      'created_at': nowIso(),
    });
    await db.enqueue('supplier.create', {
      'id': id,
      'name': name,
      'phone': phone,
      'address': address,
      'notes': notes,
    });
    return id;
  }

  // -------------------------------------------------------------- purchases

  /// body mirrors POST /api/purchases.
  Future<String> createPurchase(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    final items = (body['items'] as List?) ?? const [];
    final transport = _num(body['transport']);
    final discount = _num(body['discount']);
    double subtotal = 0;
    for (final it in items) {
      final m = Map<String, dynamic>.from(it as Map);
      subtotal += _num(m['qty']) * _num(m['unit_price']);
    }
    final total = subtotal + transport - discount;
    final warehouseId = body['warehouse_id'] as String?;

    await db.upsert('purchases', {
      'id': id,
      'invoice_no': body['invoice_no'],
      'supplier_id': body['supplier_id'],
      'purchase_date': body['purchase_date'] ?? todayStr(),
      'transport': transport,
      'discount': discount,
      'total': total,
      'amount_paid': _num(body['amount_paid']),
      'payment_method': body['payment_method'],
      'notes': body['notes'],
      'warehouse_id': warehouseId,
      'status': 'received',
      'created_at': nowIso(),
    });

    for (final it in items) {
      final m = Map<String, dynamic>.from(it as Map);
      final itemId = m['item_id'] as String;
      final qty = _num(m['qty']);
      final price = _num(m['unit_price']);
      final piId = newId();
      await db.upsert('purchase_items', {
        'id': piId,
        'purchase_id': id,
        'item_id': itemId,
        'qty': qty,
        'unit_price': price,
        'unit_id': m['unit_id'],
        'expiry_date': m['expiry_date'],
      });
      await db.applyMovement(
        itemId: itemId,
        qty: qty,
        warehouseId: warehouseId,
        unitCost: price,
        type: 'purchase_receive',
        refType: 'purchase',
        refId: id,
      );
    }

    await db.enqueue('purchase.create', {
      'id': id,
      'invoice_no': body['invoice_no'],
      'supplier_id': body['supplier_id'],
      'purchase_date': body['purchase_date'] ?? todayStr(),
      'transport': transport,
      'discount': discount,
      'amount_paid': _num(body['amount_paid']),
      'payment_method': body['payment_method'],
      'notes': body['notes'],
      'warehouse_id': warehouseId,
      'items': [
        for (final it in items)
          Map<String, dynamic>.from(it as Map),
      ],
    });
    return id;
  }

  Future<String> recordPayment(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    final amount = _num(body['amount']);
    await db.upsert('supplier_payments', {
      'id': id,
      'supplier_id': body['supplier_id'],
      'purchase_id': body['purchase_id'],
      'amount': amount,
      'method': body['method'],
      'paid_at': body['paid_at'] ?? nowIso(),
      'note': body['note'],
    });
    // Keep purchase.amount_paid in sync locally.
    final pid = body['purchase_id'] as String?;
    if (pid != null) {
      final p = await db.byId('purchases', pid);
      if (p != null) {
        final cur = (p['amount_paid'] as num?)?.toDouble() ?? 0;
        await db.upsert('purchases', {...p, 'amount_paid': cur + amount});
      }
    }
    await db.enqueue('payment.create', {
      'id': id,
      'supplier_id': body['supplier_id'],
      'purchase_id': body['purchase_id'],
      'amount': amount,
      'method': body['method'],
      'paid_at': body['paid_at'],
      'note': body['note'],
    });
    return id;
  }

  // -------------------------------------------------------------------- ops

  Future<String> createIssue(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    final items = (body['items'] as List?) ?? const [];
    await db.upsert('stock_issues', {
      'id': id,
      'warehouse_id': body['warehouse_id'],
      'purpose': body['purpose'] ?? 'general',
      'recipient': body['recipient'],
      'issued_at': body['issued_at'] ?? nowIso(),
      'status': 'issued',
    });
    for (final it in items) {
      final m = Map<String, dynamic>.from(it as Map);
      final itemId = m['item_id'] as String;
      final qty = _num(m['qty']);
      await db.upsert('stock_issue_items', {
        'id': newId(),
        'issue_id': id,
        'item_id': itemId,
        'qty': qty,
      });
      await db.applyMovement(
        itemId: itemId,
        qty: -qty,
        warehouseId: body['warehouse_id'] as String?,
        type: 'manual_issue',
        refType: 'issue',
        refId: id,
      );
    }
    await db.enqueue('issue.create', {
      'id': id,
      'warehouse_id': body['warehouse_id'],
      'purpose': body['purpose'],
      'recipient': body['recipient'],
      'issued_at': body['issued_at'],
      'items': [
        for (final it in items) Map<String, dynamic>.from(it as Map),
      ],
    });
    return id;
  }

  Future<String> createWastage(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    final qty = _num(body['qty']);
    final itemId = body['item_id'] as String;
    await db.upsert('wastage', {
      'id': id,
      'item_id': itemId,
      'warehouse_id': body['warehouse_id'],
      'qty': qty,
      'reason': body['reason'],
      'wastage_date': body['wastage_date'] ?? todayStr(),
    });
    await db.applyMovement(
      itemId: itemId,
      qty: -qty,
      warehouseId: body['warehouse_id'] as String?,
      type: 'wastage',
      refType: 'wastage',
      refId: id,
    );
    await db.enqueue('wastage.create', {
      'id': id,
      'item_id': itemId,
      'warehouse_id': body['warehouse_id'],
      'qty': qty,
      'reason': body['reason'],
      'wastage_date': body['wastage_date'],
    });
    return id;
  }

  Future<String> createAdjustment(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    await db.upsert('stock_adjustments', {
      'id': id,
      'item_id': body['item_id'],
      'warehouse_id': body['warehouse_id'],
      'actual_qty': _num(body['actual_qty']),
      'reason': body['reason'],
      'status': 'pending',
      'created_at': nowIso(),
    });
    await db.enqueue('adjustment.request', {
      'id': id,
      'item_id': body['item_id'],
      'warehouse_id': body['warehouse_id'],
      'actual_qty': _num(body['actual_qty']),
      'reason': body['reason'],
    });
    return id;
  }

  /// Approve/reject a pending adjustment. On approve the signed delta is
  /// applied to local stock immediately.
  Future<void> decideAdjustment(String id, bool approve) async {
    final adj = await db.byId('stock_adjustments', id);
    if (adj == null) return;
    final newStatus = approve ? 'approved' : 'rejected';
    await db.upsert('stock_adjustments', {...adj, 'status': newStatus});
    if (approve) {
      final itemId = adj['item_id'] as String;
      final wh = adj['warehouse_id'] as String?;
      final actual = (adj['actual_qty'] as num?)?.toDouble() ?? 0;
      final rows = await db.query(
        'SELECT COALESCE(SUM(qty),0) AS q FROM stock_balances '
        'WHERE item_id = ? AND warehouse_id = ?',
        [itemId, wh ?? ''],
      );
      final current = (rows.first['q'] as num?)?.toDouble() ?? 0;
      final delta = actual - current;
      if (delta != 0) {
        await db.applyMovement(
          itemId: itemId,
          qty: delta,
          warehouseId: wh,
          type: 'adjustment',
          refType: 'adjustment',
          refId: id,
        );
      }
    }
    await db.enqueue('adjustment.decide', {'id': id, 'approve': approve});
  }

  Future<String> createTransfer(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    await db.upsert('stock_transfers', {
      'id': id,
      'item_id': body['item_id'],
      'from_warehouse_id': body['from_warehouse_id'],
      'to_warehouse_id': body['to_warehouse_id'],
      'qty': _num(body['qty']),
      'note': body['note'],
      'status': 'pending',
      'created_at': nowIso(),
    });
    await db.enqueue('transfer.create', {
      'id': id,
      'item_id': body['item_id'],
      'from_warehouse_id': body['from_warehouse_id'],
      'to_warehouse_id': body['to_warehouse_id'],
      'qty': _num(body['qty']),
      'note': body['note'],
    });
    return id;
  }

  Future<void> completeTransfer(String id) async {
    final t = await db.byId('stock_transfers', id);
    if (t == null || t['status'] == 'completed') return;
    await db.upsert('stock_transfers', {...t, 'status': 'completed'});
    final itemId = t['item_id'] as String;
    final qty = (t['qty'] as num?)?.toDouble() ?? 0;
    // avg cost of source warehouse balance for the inbound leg
    final bal = await db.query(
      'SELECT avg_cost FROM stock_balances WHERE item_id = ? AND warehouse_id = ?',
      [itemId, t['from_warehouse_id'] ?? ''],
    );
    final cost = bal.isEmpty
        ? null
        : (bal.first['avg_cost'] as num?)?.toDouble();
    await db.applyMovement(
      itemId: itemId,
      qty: -qty,
      warehouseId: t['from_warehouse_id'] as String?,
      type: 'transfer_out',
      refType: 'transfer',
      refId: id,
    );
    await db.applyMovement(
      itemId: itemId,
      qty: qty,
      warehouseId: t['to_warehouse_id'] as String?,
      unitCost: cost,
      type: 'transfer_in',
      refType: 'transfer',
      refId: id,
    );
    await db.enqueue('transfer.complete', {'id': id});
  }

  // ------------------------------------------------------------------ meals

  Future<String> createMealPlan(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    await db.upsert('meal_plans', {
      'id': id,
      'plan_date': body['plan_date'] ?? todayStr(),
      'meal_type': body['meal_type'] ?? 'lunch',
      'planned_servings': _num(body['planned_servings']),
      'recipe_id': body['recipe_id'],
      'note': body['note'],
      'status': 'planned',
    });
    await db.enqueue('meal_plan.create', {
      'id': id,
      'plan_date': body['plan_date'] ?? todayStr(),
      'meal_type': body['meal_type'],
      'planned_servings': _num(body['planned_servings']),
      'recipe_id': body['recipe_id'],
      'note': body['note'],
    });
    return id;
  }

  Future<void> updateMealPlanStatus(String id, String status) async {
    final p = await db.byId('meal_plans', id);
    if (p != null) await db.upsert('meal_plans', {...p, 'status': status});
    // No dedicated sync op for plan status; send a full meal_plan.create
    // payload so the server upserts by id.
    await db.enqueue('meal_plan.create', {
      'id': id,
      'plan_date': p?['plan_date'],
      'meal_type': p?['meal_type'],
      'planned_servings': p?['planned_servings'],
      'recipe_id': p?['recipe_id'],
      'note': p?['note'],
      'status': status,
    });
  }

  Future<String> createRecipe(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    await db.upsert('recipes', {
      'id': id,
      'name': body['name'],
      'name_ur': body['name_ur'],
      'meal_type': body['meal_type'],
      'base_servings': _num(body['base_servings'], 1),
      'is_active': true,
      'created_at': nowIso(),
    });
    final ings = (body['ingredients'] as List?) ?? const [];
    for (final it in ings) {
      final m = Map<String, dynamic>.from(it as Map);
      await db.upsert('recipe_ingredients', {
        'id': newId(),
        'recipe_id': id,
        'item_id': m['item_id'],
        'qty': _num(m['qty']),
      });
    }
    await db.enqueue('recipe.create', {
      'id': id,
      'name': body['name'],
      'name_ur': body['name_ur'],
      'meal_type': body['meal_type'],
      'base_servings': _num(body['base_servings'], 1),
      'ingredients': [
        for (final it in ings) Map<String, dynamic>.from(it as Map),
      ],
    });
    return id;
  }

  /// Resolve the effective ingredient list for a meal: explicit
  /// `ingredients` win; otherwise scale recipe_ingredients by
  /// planned_servings / base_servings.
  Future<List<Map<String, dynamic>>> _mealIngredients(
    Map<String, dynamic> body,
  ) async {
    final explicit = body['ingredients'] as List?;
    if (explicit != null && explicit.isNotEmpty) {
      return [for (final e in explicit) Map<String, dynamic>.from(e as Map)];
    }
    final recipeId = body['recipe_id'] as String?;
    if (recipeId == null) return const [];
    final recipe = await db.byId('recipes', recipeId);
    if (recipe == null) return const [];
    final base = (recipe['base_servings'] as num?)?.toDouble() ?? 1;
    final servings = _num(body['planned_servings'], 1);
    final factor = base > 0 ? servings / base : servings;
    final rows = await db.query(
      'SELECT * FROM recipe_ingredients WHERE recipe_id = ?',
      [recipeId],
    );
    return [
      for (final r in rows)
        {
          'item_id': r['item_id'],
          'qty': ((r['qty'] as num?)?.toDouble() ?? 0) * factor,
        },
    ];
  }

  /// POST /api/meals equivalent — issues stock via meal_issue movements.
  Future<String> createMeal(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    final ingredients = await _mealIngredients(body);
    await db.upsert('meals', {
      'id': id,
      'name': body['name'] ?? 'Meal',
      'meal_date': body['meal_date'] ?? todayStr(),
      'meal_type': body['meal_type'],
      'planned_servings': _num(body['planned_servings']),
      'recipe_id': body['recipe_id'],
      'meal_plan_id': body['meal_plan_id'],
      'warehouse_id': body['warehouse_id'],
      'cook_name': body['cook_name'],
      'cooking_expense': _num(body['cooking_expense']),
      'status': 'cooked',
      'created_at': nowIso(),
    });
    for (final ing in ingredients) {
      final itemId = ing['item_id'] as String;
      final qty = _num(ing['qty']);
      await db.upsert('meal_consumptions', {
        'id': newId(),
        'meal_id': id,
        'item_id': itemId,
        'qty': qty,
      });
      await db.applyMovement(
        itemId: itemId,
        qty: -qty,
        warehouseId: body['warehouse_id'] as String?,
        type: 'meal_issue',
        refType: 'meal',
        refId: id,
      );
    }
    await db.enqueue('meal.issue', {
      'id': id,
      'name': body['name'],
      'meal_date': body['meal_date'] ?? todayStr(),
      'meal_type': body['meal_type'],
      'planned_servings': _num(body['planned_servings']),
      'recipe_id': body['recipe_id'],
      'meal_plan_id': body['meal_plan_id'],
      'warehouse_id': body['warehouse_id'],
      'cook_name': body['cook_name'],
      'cooking_expense': _num(body['cooking_expense']),
      if (body['ingredients'] != null) 'ingredients': body['ingredients'],
    });
    return id;
  }

  /// POST /api/meals/:id/complete — actual servings, returns, waste.
  Future<void> completeMeal(String id, Map<String, dynamic> body) async {
    final meal = await db.byId('meals', id);
    if (meal == null || meal['status'] == 'completed') return;
    await db.upsert('meals', {
      ...meal,
      'actual_servings': body['actual_servings'] ?? meal['planned_servings'],
      'waste_qty': _num(body['waste_qty']),
      'waste_cost': _num(body['waste_cost']),
      'cooking_expense': _num(body['cooking_expense'],
          (meal['cooking_expense'] as num?)?.toDouble() ?? 0),
      'status': 'completed',
    });
    final returns = (body['returns'] as List?) ?? const [];
    for (final r in returns) {
      final m = Map<String, dynamic>.from(r as Map);
      final itemId = m['item_id'] as String;
      final qty = _num(m['qty']);
      final cost = m['unit_cost'] == null ? null : _num(m['unit_cost']);
      await db.upsert('meal_returns', {
        'id': newId(),
        'meal_id': id,
        'item_id': itemId,
        'qty': qty,
        'unit_cost': cost,
      });
      await db.applyMovement(
        itemId: itemId,
        qty: qty,
        warehouseId: meal['warehouse_id'] as String?,
        unitCost: cost,
        type: 'meal_return',
        refType: 'meal',
        refId: id,
      );
    }
    final wasteQty = _num(body['waste_qty']);
    // Waste is tracked on the meal row (waste_qty/waste_cost). If the caller
    // supplies a concrete waste item, record a wastage movement for it.
    final wasteItemId = body['waste_item_id'] as String?;
    if (wasteQty > 0 && wasteItemId != null && wasteItemId.isNotEmpty) {
      await db.applyMovement(
        itemId: wasteItemId,
        qty: -wasteQty,
        warehouseId: meal['warehouse_id'] as String?,
        type: 'wastage',
        refType: 'meal',
        refId: id,
        note: 'Meal waste',
      );
    }
    await db.enqueue('meal.complete', {
      'id': id,
      'actual_servings': body['actual_servings'],
      'returns': body['returns'],
      'waste_qty': body['waste_qty'],
      'waste_cost': body['waste_cost'],
      'cooking_expense': body['cooking_expense'],
    });
  }

  // ---------------------------------------------------------------- finance

  Future<String> createExpense(Map<String, dynamic> body) async {
    final id = body['id'] as String? ?? newId();
    await db.upsert('expenses', {
      'id': id,
      'category_id': body['category_id'],
      'amount': _num(body['amount']),
      'expense_date': body['expense_date'] ?? todayStr(),
      'method': body['method'],
      'description': body['description'],
      'receipt_url': body['receipt_url'],
    });
    await db.enqueue('expense.create', {
      'id': id,
      'category_id': body['category_id'],
      'amount': _num(body['amount']),
      'expense_date': body['expense_date'] ?? todayStr(),
      'method': body['method'],
      'description': body['description'],
      'receipt_url': body['receipt_url'],
    });
    return id;
  }

  Future<void> putBudget(String month, double amount) async {
    // month is YYYY-MM; keep one row per month locally.
    final rows = await db.query(
      'SELECT * FROM budgets WHERE month = ?',
      [month],
    );
    final id = rows.isEmpty ? newId() : rows.first['id'] as String;
    await db.upsert('budgets', {'id': id, 'month': month, 'amount': amount});
    // There is no budget op in the sync contract — budgets are written via
    // PUT /api/budgets/:month directly when online (see finance screen).
  }

  // ------------------------------------------------------------ misc local

  Future<void> markNotificationRead(String id) async {
    final n = await db.byId('notifications', id);
    if (n != null) await db.upsert('notifications', {...n, 'is_read': true});
  }

  /// Bulk-upsert rows returned by GET /api/sync/pull.
  /// `data` maps table names -> list of row maps (snake_case keys).
  /// Row keys are filtered to real table columns so joined/computed fields
  /// in API payloads can't break the insert.
  Future<int> applyRemoteData(Map<String, dynamic> data) async {
    int count = 0;
    for (final entry in data.entries) {
      final table = _pullTableName(entry.key);
      if (table == null) continue;
      final rows = entry.value;
      if (rows is! List) continue;
      final cols = await _columns(table);
      for (final r in rows) {
        if (r is! Map) continue;
        final filtered = <String, Object?>{
          for (final e in r.entries)
            if (cols.contains(e.key)) e.key: e.value,
        };
        if (filtered.isEmpty) continue;
        if (table == 'stock_balances') {
          // warehouse_id is part of the PK — normalize NULL to ''.
          filtered['warehouse_id'] ??= '';
          if (filtered['item_id'] == null) continue;
        } else if (filtered['id'] == null) {
          continue;
        }
        await db.upsert(table, filtered);
        count++;
      }
    }
    return count;
  }

  final Map<String, Set<String>> _colCache = {};

  Future<Set<String>> _columns(String table) async {
    final cached = _colCache[table];
    if (cached != null) return cached;
    final info = await db.query('PRAGMA table_info($table)');
    final cols = <String>{
      for (final r in info) (r['name'] as String?) ?? '',
    }..remove('');
    _colCache[table] = cols;
    return cols;
  }

  static const _pullTables = {
    'categories': 'categories',
    'units': 'units',
    'warehouses': 'warehouses',
    'suppliers': 'suppliers',
    'items': 'items',
    'stock_balances': 'stock_balances',
    'stock_movements': 'stock_movements',
    'purchases': 'purchases',
    'purchase_items': 'purchase_items',
    'supplier_payments': 'supplier_payments',
    'recipes': 'recipes',
    'recipe_ingredients': 'recipe_ingredients',
    'meal_plans': 'meal_plans',
    'meals': 'meals',
    'meal_consumptions': 'meal_consumptions',
    'meal_returns': 'meal_returns',
    'expenses': 'expenses',
    'budgets': 'budgets',
    'stock_issues': 'stock_issues',
    'stock_issue_items': 'stock_issue_items',
    'wastage': 'wastage',
    'stock_adjustments': 'stock_adjustments',
    'stock_transfers': 'stock_transfers',
    'notifications': 'notifications',
    'users': 'users',
  };

  static String? _pullTableName(String key) => _pullTables[key];

  static double _num(dynamic v, [double fallback = 0]) =>
      v is num ? v.toDouble() : double.tryParse('$v') ?? fallback;
}

final repoProvider = Provider<Repo>((ref) => Repo(ref.watch(dbHelperProvider)));
