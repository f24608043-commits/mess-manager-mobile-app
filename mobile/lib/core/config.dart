/// App-wide configuration.
///
/// The API base URL can be overridden at build/run time:
///   flutter run --dart-define=API_BASE=http://192.168.1.10:4000
///
/// Defaults:
///   - Android emulator: http://10.0.2.2:4000  (10.0.2.2 = host machine)
///   - Physical device / desktop: http://<your-pc-ip>:4000
///   - If the API runs on the same machine as `flutter run` (desktop/web),
///     http://localhost:4000 works.
class ApiConfig {
  ApiConfig._();

  /// Base URL of the Mess Manager REST API (no trailing slash).
  static const String baseUrl = String.fromEnvironment(
    'API_BASE',
    defaultValue: 'http://10.0.2.2:4000',
  );

  static const String appName = 'Mess Manager';
  static const String currency = 'Rs.';
}
