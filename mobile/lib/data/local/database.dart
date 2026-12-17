import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

part 'database.g.dart';

// ---------------------------------------------------------------------------
// Tables — mirror the server schema. All ids are client-generated UUIDs,
// dates/timestamps are stored as ISO-8601 / YYYY-MM-DD text.
// ---------------------------------------------------------------------------

class Categories extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get nameUr => text().nullable()();
  TextColumn get type => text().withDefault(const Constant('item'))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Units extends Table {
  TextColumn get id => text()();
  TextColumn get code => text()();
  TextColumn get name => text()();
  TextColumn get nameUr => text().nullable()();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Warehouses extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get address => text().nullable()();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Suppliers extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get phone => text().nullable()();
  TextColumn get address => text().nullable()();
  TextColumn get notes => text().nullable()();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Items extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get nameUr => text().nullable()();
  TextColumn get categoryId => text().nullable()();
  TextColumn get unitId => text().nullable()();
  RealColumn get minStock => real().withDefault(const Constant(0.0))();
  TextColumn get storageLocation => text().nullable()();
  TextColumn get warehouseId => text().nullable()();
  BoolColumn get tracksExpiry => boolean().withDefault(const Constant(false))();
  BoolColumn get isActive => boolean().withDefault(const Constant(true))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class StockBalances extends Table {
  TextColumn get itemId => text()();
  TextColumn get warehouseId => text().withDefault(const Constant(''))();
  RealColumn get qty => real().withDefault(const Constant(0.0))();
  RealColumn get avgCost => real().withDefault(const Constant(0.0))();
  TextColumn get updatedAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {itemId, warehouseId};
}

class StockMovements extends Table {
  TextColumn get id => text()();
  TextColumn get itemId => text()();
  TextColumn get warehouseId => text().nullable()();
  TextColumn get type => text()();
  RealColumn get qty => real()(); // signed
  RealColumn get unitCost => real().nullable()();
  TextColumn get refType => text().nullable()();
  TextColumn get refId => text().nullable()();
  TextColumn get note => text().nullable()();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Purchases extends Table {
  TextColumn get id => text()();
  TextColumn get invoiceNo => text().nullable()();
  TextColumn get supplierId => text().nullable()();
  TextColumn get purchaseDate => text().nullable()();
  RealColumn get transport => real().withDefault(const Constant(0.0))();
  RealColumn get discount => real().withDefault(const Constant(0.0))();
  RealColumn get total => real().withDefault(const Constant(0.0))();
  RealColumn get amountPaid => real().withDefault(const Constant(0.0))();
  TextColumn get paymentMethod => text().nullable()();
  TextColumn get notes => text().nullable()();
  TextColumn get warehouseId => text().nullable()();
  TextColumn get status => text().withDefault(const Constant('received'))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class PurchaseItems extends Table {
  TextColumn get id => text()();
  TextColumn get purchaseId => text()();
  TextColumn get itemId => text()();
  RealColumn get qty => real()();
  RealColumn get unitPrice => real()();
  TextColumn get unitId => text().nullable()();
  TextColumn get expiryDate => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class SupplierPayments extends Table {
  TextColumn get id => text()();
  TextColumn get supplierId => text()();
  TextColumn get purchaseId => text().nullable()();
  RealColumn get amount => real()();
  TextColumn get method => text().nullable()();
  TextColumn get paidAt => text().nullable()();
  TextColumn get note => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Recipes extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get nameUr => text().nullable()();
  TextColumn get mealType => text().nullable()();
  RealColumn get baseServings => real().withDefault(const Constant(1.0))();
  BoolColumn get isActive => boolean().withDefault(const Constant(true))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class RecipeIngredients extends Table {
  TextColumn get id => text()();
  TextColumn get recipeId => text()();
  TextColumn get itemId => text()();
  RealColumn get qty => real()(); // qty for base_servings

  @override
  Set<Column> get primaryKey => {id};
}

class MealPlans extends Table {
  TextColumn get id => text()();
  TextColumn get planDate => text()();
  TextColumn get mealType => text().withDefault(const Constant('lunch'))();
  RealColumn get plannedServings => real().withDefault(const Constant(0.0))();
  TextColumn get recipeId => text().nullable()();
  TextColumn get note => text().nullable()();
  TextColumn get status => text().withDefault(const Constant('planned'))();

  @override
  Set<Column> get primaryKey => {id};
}

class Meals extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get mealDate => text()();
  TextColumn get mealType => text().nullable()();
  RealColumn get plannedServings => real().withDefault(const Constant(0.0))();
  RealColumn get actualServings => real().nullable()();
  TextColumn get recipeId => text().nullable()();
  TextColumn get mealPlanId => text().nullable()();
  TextColumn get warehouseId => text().nullable()();
  TextColumn get cookName => text().nullable()();
  RealColumn get cookingExpense => real().withDefault(const Constant(0.0))();
  RealColumn get wasteQty => real().withDefault(const Constant(0.0))();
  RealColumn get wasteCost => real().withDefault(const Constant(0.0))();
  TextColumn get status => text().withDefault(const Constant('planned'))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class MealConsumptions extends Table {
  TextColumn get id => text()();
  TextColumn get mealId => text()();
  TextColumn get itemId => text()();
  RealColumn get qty => real()();

  @override
  Set<Column> get primaryKey => {id};
}

class MealReturns extends Table {
  TextColumn get id => text()();
  TextColumn get mealId => text()();
  TextColumn get itemId => text()();
  RealColumn get qty => real()();
  RealColumn get unitCost => real().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Expenses extends Table {
  TextColumn get id => text()();
  TextColumn get categoryId => text().nullable()();
  RealColumn get amount => real()();
  TextColumn get expenseDate => text().nullable()();
  TextColumn get method => text().nullable()();
  TextColumn get description => text().nullable()();
  TextColumn get receiptUrl => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Budgets extends Table {
  TextColumn get id => text()();
  TextColumn get month => text()(); // YYYY-MM
  RealColumn get amount => real()();

  @override
  Set<Column> get primaryKey => {id};
}

class StockIssues extends Table {
  TextColumn get id => text()();
  TextColumn get warehouseId => text().nullable()();
  TextColumn get purpose => text()();
  TextColumn get recipient => text().nullable()();
  TextColumn get issuedAt => text().nullable()();
  TextColumn get status => text().withDefault(const Constant('issued'))();

  @override
  Set<Column> get primaryKey => {id};
}

class StockIssueItems extends Table {
  TextColumn get id => text()();
  TextColumn get issueId => text()();
  TextColumn get itemId => text()();
  RealColumn get qty => real()();

  @override
  Set<Column> get primaryKey => {id};
}

class Wastage extends Table {
  TextColumn get id => text()();
  TextColumn get itemId => text()();
  TextColumn get warehouseId => text().nullable()();
  RealColumn get qty => real()();
  TextColumn get reason => text().nullable()();
  TextColumn get wastageDate => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class StockAdjustments extends Table {
  TextColumn get id => text()();
  TextColumn get itemId => text()();
  TextColumn get warehouseId => text().nullable()();
  RealColumn get actualQty => real()();
  TextColumn get reason => text().nullable()();
  TextColumn get status => text().withDefault(const Constant('pending'))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class StockTransfers extends Table {
  TextColumn get id => text()();
  TextColumn get itemId => text()();
  TextColumn get fromWarehouseId => text().nullable()();
  TextColumn get toWarehouseId => text().nullable()();
  RealColumn get qty => real()();
  TextColumn get note => text().nullable()();
  TextColumn get status => text().withDefault(const Constant('pending'))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Notifications extends Table {
  TextColumn get id => text()();
  TextColumn get title => text()();
  TextColumn get body => text().nullable()();
  TextColumn get type => text().nullable()();
  BoolColumn get isRead => boolean().withDefault(const Constant(false))();
  TextColumn get createdAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

class Users extends Table {
  TextColumn get id => text()();
  TextColumn get username => text()();
  TextColumn get fullName => text().nullable()();
  TextColumn get role => text().withDefault(const Constant('storekeeper'))();
  BoolColumn get isActive => boolean().withDefault(const Constant(true))();

  @override
  Set<Column> get primaryKey => {id};
}

class Settings extends Table {
  TextColumn get key => text()();
  TextColumn get value => text().nullable()();

  @override
  Set<Column> get primaryKey => {key};
}

class SyncQueue extends Table {
  TextColumn get key => text()();
  TextColumn get op => text()();
  TextColumn get payload => text()();
  TextColumn get status => text().withDefault(const Constant('pending'))();
  IntColumn get attempts => integer().withDefault(const Constant(0))();
  TextColumn get lastError => text().nullable()();
  TextColumn get createdAt => text()();
  TextColumn get appliedAt => text().nullable()();

  @override
  Set<Column> get primaryKey => {key};
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

@DriftDatabase(tables: [
  Categories,
  Units,
  Warehouses,
  Suppliers,
  Items,
  StockBalances,
  StockMovements,
  Purchases,
  PurchaseItems,
  SupplierPayments,
  Recipes,
  RecipeIngredients,
  MealPlans,
  Meals,
  MealConsumptions,
  MealReturns,
  Expenses,
  Budgets,
  StockIssues,
  StockIssueItems,
  Wastage,
  StockAdjustments,
  StockTransfers,
  Notifications,
  Users,
  Settings,
  SyncQueue,
])
class MessDatabase extends _$MessDatabase {
  MessDatabase() : super(_openConnection());

  @override
  int get schemaVersion => 1;

  static QueryExecutor _openConnection() {
    return LazyDatabase(() async {
      final dir = await getApplicationDocumentsDirectory();
      final file = File(p.join(dir.path, 'mess_manager.db'));
      return NativeDatabase.createInBackground(file);
    });
  }
}
