import '../../core/api.dart';

class ReportApi {
  ReportApi(this.api);
  final ApiService api;

  Future<Map<String, dynamic>> dashboard(String period) =>
      api.get<Map<String, dynamic>>('/dashboard', query: {'period': period});

  Future<Map<String, dynamic>> dailyRegister(String date) =>
      api.get<Map<String, dynamic>>('/reports/daily-register',
          query: {'date': date});

  Future<Map<String, dynamic>> mealAnalytics(String month) =>
      api.get<Map<String, dynamic>>('/reports/meal-analytics',
          query: {'month': month});

  Future<Map<String, dynamic>> expensesReport(String month) =>
      api.get<Map<String, dynamic>>('/reports/expenses',
          query: {'month': month});

  Future<Map<String, dynamic>> purchasesReport({String? from, String? to}) =>
      api.get<Map<String, dynamic>>('/reports/purchases',
          query: {'from': from, 'to': to});

  Future<List<dynamic>> supplierBalances() =>
      api.get<List<dynamic>>('/reports/supplier-balances');

  Future<List<dynamic>> wastageReport({String? from, String? to}) =>
      api.get<List<dynamic>>('/reports/wastage',
          query: {'from': from, 'to': to});

  Future<List<dynamic>> priceHistory(String itemId) =>
      api.get<List<dynamic>>('/reports/price-history/$itemId');

  Future<List<dynamic>> stockAudit({String? status, String? from, String? to}) =>
      api.get<List<dynamic>>('/reports/stock-audit', query: {
        'status': status,
        'from': from,
        'to': to,
      });
}
