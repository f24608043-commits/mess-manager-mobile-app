import '../../core/api.dart';

class SyncApi {
  SyncApi(this.api);
  final ApiService api;

  /// POST /api/sync/push {device_id, ops:[{key, op, payload}]}
  Future<Map<String, dynamic>> push({
    required String deviceId,
    required List<Map<String, dynamic>> ops,
  }) async {
    final res = await api.post('/sync/push', {
      'device_id': deviceId,
      'ops': ops,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  /// GET /api/sync/pull?since=<iso>
  Future<Map<String, dynamic>> pull({String? since}) async {
    final res = await api.get('/sync/pull', query: {'since': since});
    return Map<String, dynamic>.from(res as Map);
  }
}
