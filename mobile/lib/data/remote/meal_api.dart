import '../../core/api.dart';

class MealApi {
  MealApi(this.api);
  final ApiService api;

  Future<List<dynamic>> recipes() => api.get<List<dynamic>>('/recipes');

  Future<dynamic> createRecipe(Map<String, dynamic> body) =>
      api.post<dynamic>('/recipes', body);

  Future<dynamic> updateRecipe(String id, Map<String, dynamic> body) =>
      api.patch<dynamic>('/recipes/$id', body);

  Future<List<dynamic>> mealPlans({String? from, String? to}) =>
      api.get<List<dynamic>>('/meal-plans', query: {
        'from': from,
        'to': to,
      });

  Future<dynamic> createMealPlan(Map<String, dynamic> body) =>
      api.post<dynamic>('/meal-plans', body);

  Future<dynamic> updateMealPlan(String id, Map<String, dynamic> body) =>
      api.patch<dynamic>('/meal-plans/$id', body);

  /// POST /api/meals/calculate — scaled ingredients + cost estimate.
  Future<Map<String, dynamic>> calculate({
    required String recipeId,
    required double servings,
    String? warehouseId,
  }) =>
      api.post<Map<String, dynamic>>('/meals/calculate', {
        'recipe_id': recipeId,
        'servings': servings,
        'warehouse_id': warehouseId,
      });

  Future<dynamic> createMeal(Map<String, dynamic> body) =>
      api.post<dynamic>('/meals', body);

  Future<dynamic> completeMeal(String id, Map<String, dynamic> body) =>
      api.post<dynamic>('/meals/$id/complete', body);

  Future<List<dynamic>> meals({String? from, String? to, String? status}) =>
      api.get<List<dynamic>>('/meals', query: {
        'from': from,
        'to': to,
        'status': status,
      });

  Future<Map<String, dynamic>> meal(String id) =>
      api.get<Map<String, dynamic>>('/meals/$id');
}
