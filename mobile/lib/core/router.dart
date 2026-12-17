import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/auth/login_screen.dart';
import '../features/auth/splash_screen.dart';
import '../features/finance/finance_screens.dart';
import '../features/home/home_screen.dart';
import '../features/meals/meal_detail_screen.dart';
import '../features/meals/meals_screen.dart';
import '../features/meals/prepare_meal_screen.dart';
import '../features/meals/recipe_editor_screen.dart';
import '../features/more/more_screens.dart';
import '../features/more/system_screens.dart';
import '../features/ops/ops_screens.dart';
import '../features/purchases/new_purchase_screen.dart';
import '../features/purchases/purchase_detail_screen.dart';
import '../features/purchases/purchases_screen.dart';
import '../features/stock/add_item_screen.dart';
import '../features/stock/item_detail_screen.dart';
import '../features/stock/stock_screen.dart';

/// Path of each bottom-nav tab.
const kTabPaths = ['/home', '/stock', '/purchases', '/meals', '/more'];

final routerProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/splash',
    routes: [
      GoRoute(path: '/splash', builder: (_, __) => const SplashScreen()),
      GoRoute(path: '/login', builder: (_, __) => const LoginScreen()),

      // Bottom-nav tabs — each renders the shared shell.
      GoRoute(path: '/home', builder: (_, __) => const HomeScreen()),
      GoRoute(path: '/stock', builder: (_, __) => const StockScreen()),
      GoRoute(
          path: '/purchases', builder: (_, __) => const PurchasesScreen()),
      GoRoute(path: '/meals', builder: (_, __) => const MealsScreen()),
      GoRoute(path: '/more', builder: (_, __) => const MoreScreen()),

      // Stock
      GoRoute(
        path: '/items/new',
        builder: (_, state) =>
            AddItemScreen(item: state.extra as Map<String, Object?>?),
      ),
      GoRoute(
        path: '/items/:id',
        builder: (_, state) =>
            ItemDetailScreen(id: state.pathParameters['id']!),
      ),

      // Purchases
      GoRoute(
          path: '/purchases/new', builder: (_, __) => const NewPurchaseScreen()),
      GoRoute(
        path: '/purchases/:id',
        builder: (_, state) =>
            PurchaseDetailScreen(id: state.pathParameters['id']!),
      ),

      // Meals
      GoRoute(
        path: '/recipes/new',
        builder: (_, state) => RecipeEditorScreen(
          recipe: state.extra as Map<String, Object?>?,
        ),
      ),
      GoRoute(
        path: '/meals/prepare',
        builder: (_, state) => PrepareMealScreen(
          plan: state.extra as Map<String, Object?>?,
        ),
      ),
      GoRoute(
        path: '/meals/:id',
        builder: (_, state) =>
            MealDetailScreen(id: state.pathParameters['id']!),
      ),

      // Ops
      GoRoute(path: '/ops/issues', builder: (_, __) => const IssuesScreen()),
      GoRoute(path: '/ops/wastage', builder: (_, __) => const WastageScreen()),
      GoRoute(
          path: '/ops/adjustments',
          builder: (_, __) => const AdjustmentsScreen()),
      GoRoute(
          path: '/ops/transfers', builder: (_, __) => const TransfersScreen()),
      GoRoute(
          path: '/ops/shopping', builder: (_, __) => const ShoppingScreen()),

      // Finance
      GoRoute(
          path: '/finance/expenses',
          builder: (_, __) => const ExpensesScreen()),
      GoRoute(
          path: '/finance/budgets', builder: (_, __) => const BudgetsScreen()),

      // More
      GoRoute(
          path: '/more/suppliers', builder: (_, __) => const SuppliersScreen()),
      GoRoute(
        path: '/more/suppliers/:id',
        builder: (_, state) =>
            SupplierDetailScreen(id: state.pathParameters['id']!),
      ),
      GoRoute(path: '/more/reports', builder: (_, __) => const ReportsScreen()),
      GoRoute(path: '/more/users', builder: (_, __) => const UsersScreen()),
      GoRoute(
          path: '/more/notifications',
          builder: (_, __) => const NotificationsScreen()),
      GoRoute(path: '/more/settings', builder: (_, __) => const SettingsScreen()),
      GoRoute(path: '/more/sync', builder: (_, __) => const SyncQueueScreen());
      GoRoute(path: '/more/audit', builder: (_, __) => const AuditScreen());
    ],
  );
});
