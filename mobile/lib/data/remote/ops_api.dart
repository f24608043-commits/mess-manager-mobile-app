import '../../core/api.dart';

class OpsApi {
  OpsApi(this.api);
  final ApiService api;

  // -- stock issues --------------------------------------------------------
  Future<dynamic> createIssue(Map<String, dynamic> body) =>
      api.post<dynamic>('/issues', body);

  Future<List<dynamic>> issues() => api.get<List<dynamic>>('/issues');

  // -- wastage -------------------------------------------------------------
  Future<dynamic> createWastage(Map<String, dynamic> body) =>
      api.post<dynamic>('/wastage', body);

  Future<List<dynamic>> wastage({String? from, String? to}) =>
      api.get<List<dynamic>>('/wastage', query: {'from': from, 'to': to});

  // -- adjustments / verification ------------------------------------------
  Future<dynamic> createAdjustment(Map<String, dynamic> body) =>
      api.post<dynamic>('/adjustments', body);

  Future<List<dynamic>> adjustments({String? status}) =>
      api.get<List<dynamic>>('/adjustments', query: {'status': status});

  Future<dynamic> decideAdjustment(String id, bool approve) =>
      api.post<dynamic>('/adjustments/$id/decision', {'approve': approve});

  // -- transfers -----------------------------------------------------------
  Future<dynamic> createTransfer(Map<String, dynamic> body) =>
      api.post<dynamic>('/transfers', body);

  Future<List<dynamic>> transfers() => api.get<List<dynamic>>('/transfers');

  Future<dynamic> completeTransfer(String id) =>
      api.post<dynamic>('/transfers/$id/complete');

  // -- shopping list -------------------------------------------------------
  Future<List<dynamic>> shoppingList() =>
      api.get<List<dynamic>>('/stock/shopping-list');

  // -- stock reads ---------------------------------------------------------
  Future<List<dynamic>> lowStock() => api.get<List<dynamic>>('/stock/low');

  Future<Map<String, dynamic>> stockValuation() =>
      api.get<Map<String, dynamic>>('/stock/valuation');
}
