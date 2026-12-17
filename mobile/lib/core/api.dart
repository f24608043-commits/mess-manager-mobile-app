import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'config.dart';
import 'token_storage.dart';

final tokenStorageProvider = Provider<TokenStorage>((ref) => TokenStorage());

/// Shared Dio-backed API client. All endpoints live under /api.
class ApiService {
  ApiService(this._storage)
      : _dio = Dio(
          BaseOptions(
            baseUrl: '${ApiConfig.baseUrl}/api',
            connectTimeout: const Duration(seconds: 10),
            receiveTimeout: const Duration(seconds: 25),
            headers: const {'Content-Type': 'application/json'},
          ),
        );

  final Dio _dio;
  final TokenStorage _storage;

  Future<Options> _opts() async {
    final token = await _storage.readToken();
    return Options(
      headers: token == null ? null : {'Authorization': 'Bearer $token'},
    );
  }

  Map<String, dynamic> _clean(Map<String, dynamic>? q) {
    if (q == null) return const {};
    return {
      for (final e in q.entries)
        if (e.value != null) e.key: e.value,
    };
  }

  dynamic _data(Response res) => res.data;

  /// GET — cast the decoded JSON body to [T] (e.g. `get<List<dynamic>>`).
  Future<T> get<T>(String path, {Map<String, dynamic>? query}) async {
    final res = await _dio.get<dynamic>(
      path,
      queryParameters: _clean(query),
      options: await _opts(),
    );
    return _data(res) as T;
  }

  Future<T> post<T>(String path, [Object? body]) async {
    final res = await _dio.post<dynamic>(
      path,
      data: body,
      options: await _opts(),
    );
    return _data(res) as T;
  }

  Future<T> put<T>(String path, [Object? body]) async {
    final res = await _dio.put<dynamic>(
      path,
      data: body,
      options: await _opts(),
    );
    return _data(res) as T;
  }

  Future<T> patch<T>(String path, [Object? body]) async {
    final res = await _dio.patch<dynamic>(
      path,
      data: body,
      options: await _opts(),
    );
    return _data(res) as T;
  }
}

final apiServiceProvider = Provider<ApiService>(
  (ref) => ApiService(ref.watch(tokenStorageProvider)),
);
