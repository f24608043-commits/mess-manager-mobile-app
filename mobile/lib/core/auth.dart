import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/remote/auth_api.dart';
import 'api.dart';
import 'token_storage.dart';

final authApiProvider = Provider<AuthApi>(
  (ref) => AuthApi(ref.watch(apiServiceProvider)),
);

class AuthState {
  const AuthState({
    this.loading = true,
    this.user,
    this.error,
  });

  final bool loading;
  final Map<String, dynamic>? user;
  final String? error;

  bool get isLoggedIn => user != null;
  String get role => user?['role'] as String? ?? '';
  String get username => user?['username'] as String? ?? '';
  bool get isAdmin => role == 'admin';

  AuthState copyWith({bool? loading, Map<String, dynamic>? user, String? error}) =>
      AuthState(
        loading: loading ?? this.loading,
        user: user ?? this.user,
        error: error,
      );
}

final authProvider = StateProvider<AuthState>((ref) => const AuthState());

/// Called from the splash screen: validates a stored token via /api/auth/me.
Future<void> restoreSession(WidgetRef ref) async {
  final storage = ref.read(tokenStorageProvider);
  final token = await storage.readToken();
  if (token == null) {
    ref.read(authProvider.notifier).state =
        const AuthState(loading: false);
    return;
  }
  try {
    final res = await ref.read(authApiProvider).me();
    final user = Map<String, dynamic>.from(res['user'] as Map? ?? const {});
    await storage.saveUser(user);
    ref.read(authProvider.notifier).state =
        AuthState(loading: false, user: user);
  } catch (_) {
    await storage.clear();
    ref.read(authProvider.notifier).state =
        const AuthState(loading: false);
  }
}

Future<bool> login(WidgetRef ref, String username, String password) async {
  ref.read(authProvider.notifier).state =
      const AuthState(loading: true);
  try {
    final res = await ref.read(authApiProvider).login(username, password);
    final token = res['token'] as String;
    final user = Map<String, dynamic>.from(res['user'] as Map? ?? const {});
    final storage = ref.read(tokenStorageProvider);
    await storage.saveToken(token);
    await storage.saveUser(user);
    ref.read(authProvider.notifier).state =
        AuthState(loading: false, user: user);
    return true;
  } catch (e) {
    ref.read(authProvider.notifier).state =
        AuthState(loading: false, error: e.toString());
    return false;
  }
}

Future<void> logout(WidgetRef ref) async {
  await ref.read(tokenStorageProvider).clear();
  ref.read(authProvider.notifier).state = const AuthState(loading: false);
}
