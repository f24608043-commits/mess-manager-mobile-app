import '../../core/api.dart';

class AuthApi {
  AuthApi(this.api);
  final ApiService api;

  /// POST /api/auth/login
  Future<Map<String, dynamic>> login(String username, String password) async {
    final res = await api.post('/auth/login', {
      'username': username,
      'password': password,
    });
    return Map<String, dynamic>.from(res as Map);
  }

  /// GET /api/auth/me
  Future<Map<String, dynamic>> me() async {
    final res = await api.get('/auth/me');
    return Map<String, dynamic>.from(res as Map);
  }

  Future<List<dynamic>> users() async => (await api.get('/users')) as List;

  Future<dynamic> createUser(Map<String, dynamic> body) =>
      api.post('/users', body);

  Future<dynamic> updateUser(String id, Map<String, dynamic> body) =>
      api.patch('/users/$id', body);
}
