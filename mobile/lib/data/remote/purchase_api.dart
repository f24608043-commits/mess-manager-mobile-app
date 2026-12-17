import '../../core/api.dart';

class PurchaseApi {
  PurchaseApi(this.api);
  final ApiService api;

  // -- suppliers -----------------------------------------------------------
  Future<List<dynamic>> suppliers() => api.get<List<dynamic>>('/suppliers');

  Future<Map<String, dynamic>> supplier(String id) =>
      api.get<Map<String, dynamic>>('/suppliers/$id');

  Future<dynamic> createSupplier(Map<String, dynamic> body) =>
      api.post<dynamic>('/suppliers', body);

  Future<List<dynamic>> supplierPayments() =>
      api.get<List<dynamic>>('/supplier-payments');

  // -- purchases -----------------------------------------------------------
  Future<dynamic> createPurchase(Map<String, dynamic> body) =>
      api.post<dynamic>('/purchases', body);

  Future<List<dynamic>> purchases({
    String? from,
    String? to,
    String? supplierId,
    String? status,
  }) =>
      api.get<List<dynamic>>('/purchases', query: {
        'from': from,
        'to': to,
        'supplier_id': supplierId,
        'status': status,
      });

  Future<Map<String, dynamic>> purchase(String id) =>
      api.get<Map<String, dynamic>>('/purchases/$id');

  Future<dynamic> createPayment(Map<String, dynamic> body) =>
      api.post<dynamic>('/supplier-payments', body);
}
