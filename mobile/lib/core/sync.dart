import 'dart:async';
import 'dart:convert';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../data/local/db_helpers.dart';
import '../data/remote/sync_api.dart';
import '../data/repositories/repository.dart';
import 'api.dart';

/// Coarse sync state shown as a banner/pill on every screen.
class SyncStatus {
  const SyncStatus({
    required this.online,
    required this.syncing,
    required this.pending,
    this.lastError,
    this.lastSyncAt,
  });

  final bool online;
  final bool syncing;
  final int pending;
  final String? lastError;
  final DateTime? lastSyncAt;

  SyncStatus copyWith({
    bool? online,
    bool? syncing,
    int? pending,
    String? lastError,
    DateTime? lastSyncAt,
    bool clearError = false,
  }) =>
      SyncStatus(
        online: online ?? this.online,
        syncing: syncing ?? this.syncing,
        pending: pending ?? this.pending,
        lastError: clearError ? null : (lastError ?? this.lastError),
        lastSyncAt: lastSyncAt ?? this.lastSyncAt,
      );

  String get label {
    if (!online) return 'Offline';
    if (syncing) return 'Syncing…';
    if (pending > 0) return '$pending pending';
    if (lastError != null) return 'Sync failed';
    return 'Synced';
  }
}

final syncStatusProvider = StateProvider<SyncStatus>((ref) => const SyncStatus(
      online: true,
      syncing: false,
      pending: 0,
    ));

final syncApiProvider = Provider<SyncApi>(
  (ref) => SyncApi(ref.watch(apiServiceProvider)),
);

/// Pushes queued ops then pulls server changes. Started after login.
class SyncService {
  SyncService(this._ref);
  final Ref _ref;

  StreamSubscription<ConnectivityResult>? _sub;
  bool _pushing = false;
  bool _started = false;
  static const _deviceIdKey = 'sync_device_id';
  static const _batchSize = 100;
  static const _uuid = Uuid();

  Db get _db => _ref.read(dbHelperProvider);
  SyncApi get _api => _ref.read(syncApiProvider);
  Repo get _repo => _ref.read(repoProvider);

  String _deviceId = '';

  Future<void> start() async {
    if (_started) return;
    _started = true;
    _deviceId = await _readDeviceId();
    // initial connectivity
    try {
      final results = await Connectivity().checkConnectivity();
      _setOnline(_isOnline(results));
    } catch (_) {
      _setOnline(true);
    }
    _sub = Connectivity().onConnectivityChanged.listen((result) {
      _setOnline(_isOnline(result));
      if (_isOnline(result)) syncNow();
    });
    unawaited(refreshPending());
    unawaited(syncNow());
  }

  void dispose() => _sub?.cancel();

  bool _isOnline(dynamic result) {
    // connectivity_plus v5 emits a single ConnectivityResult; v6 emits a
    // List — handle both defensively.
    if (result is List) {
      return result.any((r) => r != ConnectivityResult.none);
    }
    return result != ConnectivityResult.none;
  }

  void _setOnline(bool online) {
    final cur = _ref.read(syncStatusProvider);
    _ref.read(syncStatusProvider.notifier).state =
        cur.copyWith(online: online);
  }

  Future<int> refreshPending() async {
    final n = await _db.pendingCount();
    final cur = _ref.read(syncStatusProvider);
    _ref.read(syncStatusProvider.notifier).state =
        cur.copyWith(pending: n);
    return n;
  }

  /// Push pending ops (batches of <=100), then pull changes since last sync.
  Future<void> syncNow() async {
    final cur = _ref.read(syncStatusProvider);
    if (_pushing || !cur.online) return;
    _pushing = true;
    _ref.read(syncStatusProvider.notifier).state =
        cur.copyWith(syncing: true, clearError: true);
    try {
      await _pushAll();
      await _pullAll();
      await refreshPending();
      _ref.read(syncStatusProvider.notifier).state = _ref
          .read(syncStatusProvider)
          .copyWith(syncing: false, lastSyncAt: DateTime.now(), clearError: true);
    } catch (e) {
      _ref.read(syncStatusProvider.notifier).state = _ref
          .read(syncStatusProvider)
          .copyWith(syncing: false, lastError: e.toString());
      await refreshPending();
    } finally {
      _pushing = false;
    }
  }

  Future<void> _pushAll() async {
    while (true) {
      final rows = await _db.query(
        "SELECT * FROM sync_queue WHERE status = 'pending' "
        'ORDER BY created_at LIMIT $_batchSize',
      );
      if (rows.isEmpty) return;
      final ops = <Map<String, dynamic>>[];
      for (final r in rows) {
        ops.add({
          'key': r['key'],
          'op': r['op'],
          'payload': jsonDecode(r['payload'] as String? ?? '{}'),
        });
      }
      final res = await _api.push(deviceId: _deviceId, ops: ops);
      final results = (res['results'] as List?) ?? const [];
      for (final rr in results) {
        final m = Map<String, dynamic>.from(rr as Map);
        final key = m['key'] as String?;
        final status = m['status'] as String?;
        if (key == null) continue;
        if (status == 'failed') {
          await _db.execute(
            "UPDATE sync_queue SET attempts = attempts + 1, "
            "last_error = ?, status = 'pending' WHERE key = ?",
            [m['error']?.toString(), key],
          );
        } else {
          // applied | duplicate
          await _db.execute(
            "UPDATE sync_queue SET status = 'applied', applied_at = ? "
            'WHERE key = ?',
            [DateTime.now().toUtc().toIso8601String(), key],
          );
        }
      }
      // Safety: if server returned no per-key results, mark batch failed to
      // avoid an infinite loop.
      if (results.isEmpty) {
        for (final r in rows) {
          await _db.execute(
            "UPDATE sync_queue SET attempts = attempts + 1, "
            "last_error = 'no result', status = 'pending' WHERE key = ?",
            [r['key']],
          );
        }
        return;
      }
    }
  }

  Future<void> _pullAll() async {
    final last = await _lastSyncAt();
    final res = await _api.pull(since: last);
    final data = res['data'];
    if (data is Map) {
      await _repo.applyRemoteData(Map<String, dynamic>.from(data));
    }
    await _setLastSyncAt(res['synced_at'] as String? ?? DateTime.now().toUtc().toIso8601String());
  }

  Future<String?> _setting(String key) async {
    final rows = await _db.query('SELECT value FROM settings WHERE key = ?', [key]);
    return rows.isEmpty ? null : rows.first['value'] as String?;
  }

  Future<void> _setSetting(String key, String value) =>
      _db.upsert('settings', {'key': key, 'value': value});

  Future<String?> _lastSyncAt() => _setting('last_sync_at');

  Future<void> _setLastSyncAt(String iso) =>
      _setSetting('last_sync_at', iso);

  Future<String> _readDeviceId() async {
    final existing = await _setting('device_id');
    if (existing != null && existing.isNotEmpty) return existing;
    final id = 'device-${_uuid.v4()}';
    await _setSetting('device_id', id);
    return id;
  }
}

final syncServiceProvider = Provider<SyncService>((ref) {
  final svc = SyncService(ref);
  ref.onDispose(svc.dispose);
  return svc;
});
