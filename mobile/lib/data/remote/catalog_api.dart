import '../../core/api.dart';

class CatalogApi {
  CatalogApi(this.api);
  final ApiService api;

  Future<List<dynamic>> categories({String? type}) => api.get<List<dynamic>>(
        '/categories',
        query: {'type': type},
      );

  Future<dynamic> createCategory(Map<String, dynamic> body) =>
      api.post<dynamic>('/categories', body);

  Future<List<dynamic>> units() => api.get<List<dynamic>>('/units');

  Future<dynamic> createUnit(Map<String, dynamic> body) =>
      api.post<dynamic>('/units', body);

  Future<List<dynamic>> warehouses() =>
      api.get<List<dynamic>>('/warehouses');

  Future<List<dynamic>> items({
    String? q,
    String? categoryId,
    String? warehouseId,
  }) =>
      api.get<List<dynamic>>('/items', query: {
        'q': q,
        'category_id': categoryId,
        'warehouse_id': warehouseId,
      });

  Future<Map<String, dynamic>> item(String id) async {
    final res = await api.get<Map<String, dynamic>>('/items/$id');
    return res;
  }

  Future<dynamic> createItem(Map<String, dynamic> body) =>
      api.post<dynamic>('/items', body);

  Future<dynamic> updateItem(String id, Map<String, dynamic> body) =>
      api.patch<dynamic>('/items/$id', body);
}
