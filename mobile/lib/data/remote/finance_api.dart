import '../../core/api.dart';

class FinanceApi {
  FinanceApi(this.api);
  final ApiService api;

  Future<dynamic> createExpense(Map<String, dynamic> body) =>
      api.post<dynamic>('/expenses', body);

  Future<List<dynamic>> expenses({String? from, String? to}) =>
      api.get<List<dynamic>>('/expenses', query: {'from': from, 'to': to});

  Future<Map<String, dynamic>> expenseSummary({String? from, String? to}) =>
      api.get<Map<String, dynamic>>('/expenses/summary',
          query: {'from': from, 'to': to});

  Future<List<dynamic>> budgets() => api.get<List<dynamic>>('/budgets');

  /// PUT /api/budgets/:month (YYYY-MM)
  Future<dynamic> putBudget(String month, double amount) =>
      api.put<dynamic>('/budgets/$month', {'amount': amount});

  Future<Map<String, dynamic>> budgetStatus({String? month}) =>
      api.get<Map<String, dynamic>>('/budgets/status',
          query: {'month': month});
}
