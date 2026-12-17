import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api.dart';
import '../../core/auth.dart';
import '../../core/format.dart';
import '../../core/sync.dart';
import '../../core/theme.dart';
import '../../core/widgets.dart';
import '../../data/local/db_helpers.dart';
import '../../data/repositories/repository.dart';
import '../../data/remote/refresh.dart';

// ==================================================================== USERS

class UsersScreen extends ConsumerWidget {
  const UsersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authProvider);
    if (!auth.isAdmin) {
      return const AppScaffold(
        title: 'Users',
        body: EmptyState(message: 'Admins only'),
      );
    }
    final db = ref.watch(dbHelperProvider);
    return AppScaffold(
      title: 'Users',
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _addUser(context, ref),
        icon: const Icon(Icons.person_add),
        label: const Text('Add user'),
      ),
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('users', orderBy: 'username'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No users cached — go online to load');
          }
          return ListView.builder(
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final u = rows[i];
              return Card(
                margin: const EdgeInsets.symmetric(
                    horizontal: 16, vertical: 4),
                child: ListTile(
                  leading: const Icon(Icons.person_outline,
                      color: AppTheme.primary),
                  title: Text('${u['full_name'] ?? u['username'] ?? ''}'),
                  subtitle: Text('@${u['username'] ?? ''}'),
                  trailing: Chip(
                    label: Text('${u['role'] ?? ''}'),
                    visualDensity: VisualDensity.compact,
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }

  Future<void> _addUser(BuildContext context, WidgetRef ref) async {
    final username = TextEditingController();
    final password = TextEditingController();
    final name = TextEditingController();
    String role = 'storekeeper';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setD) => AlertDialog(
          title: const Text('New user'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: username,
                  decoration:
                      const InputDecoration(labelText: 'Username *'),
                ),
                TextField(
                  controller: password,
                  obscureText: true,
                  decoration:
                      const InputDecoration(labelText: 'Password *'),
                ),
                TextField(
                  controller: name,
                  decoration:
                      const InputDecoration(labelText: 'Full name'),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: role,
                  decoration: const InputDecoration(labelText: 'Role'),
                  items: const [
                    DropdownMenuItem(value: 'admin', child: Text('Admin')),
                    DropdownMenuItem(
                        value: 'storekeeper', child: Text('Storekeeper')),
                    DropdownMenuItem(value: 'cook', child: Text('Cook')),
                    DropdownMenuItem(
                        value: 'accountant', child: Text('Accountant')),
                    DropdownMenuItem(value: 'auditor', child: Text('Auditor')),
                  ],
                  onChanged: (v) => setD(() => role = v ?? role),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
    if (ok != true || username.text.trim().isEmpty) return;
    try {
      await ref.read(authApiProvider).createUser({
        'username': username.text.trim(),
        'password': password.text,
        'full_name': name.text.trim().isEmpty ? null : name.text.trim(),
        'role': role,
      });
      await ref.read(refresherProvider).users();
      if (context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('User created')));
      }
    } catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('Error: $e')));
      }
    }
  }
}

// ============================================================ NOTIFICATIONS

class NotificationsScreen extends ConsumerWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return AppScaffold(
      title: 'Notifications',
      actions: [
        IconButton(
          icon: const Icon(Icons.refresh),
          onPressed: () => ref.read(refresherProvider).notifications(),
        ),
      ],
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('notifications', orderBy: 'created_at DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'No notifications');
          }
          return ListView.builder(
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final n = rows[i];
              final read = n['is_read'] == true || n['is_read'] == 1;
              return Card(
                margin: const EdgeInsets.symmetric(
                    horizontal: 16, vertical: 4),
                child: ListTile(
                  leading: Icon(
                    read
                        ? Icons.notifications_none
                        : Icons.notifications_active,
                    color: read ? Colors.grey : AppTheme.primary,
                  ),
                  title: Text('${n['title'] ?? ''}'),
                  subtitle: Text(
                    '${n['body'] ?? ''}\n${Fmt.dateTime(n['created_at'] as String?)}',
                  ),
                  isThreeLine: true,
                  onTap: () =>
                      ref.read(repoProvider).markNotificationRead('${n['id']}'),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

// =============================================================== SETTINGS

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sync = ref.watch(syncStatusProvider);
    return AppScaffold(
      title: 'Settings',
      body: ListView(
        children: [
          const SectionTitle('Connection'),
          Card(
            margin: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(
              children: [
                ListTile(
                  leading: Icon(
                    sync.online ? Icons.cloud_done : Icons.cloud_off,
                    color: sync.online ? AppTheme.primary : AppTheme.outStock,
                  ),
                  title: Text(sync.online ? 'Online' : 'Offline'),
                  subtitle: Text(sync.label),
                ),
                ListTile(
                  leading: const Icon(Icons.sync),
                  title: const Text('Sync now'),
                  trailing: Text('${sync.pending} pending'),
                  onTap: () => ref.read(syncServiceProvider).syncNow(),
                ),
              ],
            ),
          ),
          const SectionTitle('About'),
          const Card(
            margin: EdgeInsets.symmetric(horizontal: 16),
            child: ListTile(
              leading: Icon(Icons.info_outline, color: AppTheme.primary),
              title: Text('Mess Manager'),
              subtitle: Text('v1.0.0 — hostel mess stock & meal management'),
            ),
          ),
        ],
      ),
    );
  }
}

// =========================================================== SYNC QUEUE

class SyncQueueScreen extends ConsumerWidget {
  const SyncQueueScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final db = ref.watch(dbHelperProvider);
    return AppScaffold(
      title: 'Sync Queue',
      actions: [
        IconButton(
          icon: const Icon(Icons.sync),
          onPressed: () => ref.read(syncServiceProvider).syncNow(),
        ),
      ],
      body: StreamBuilder<List<Map<String, Object?>>>(
        stream: db.watch('sync_queue', orderBy: 'created_at DESC'),
        builder: (context, snap) {
          final rows = snap.data ?? const [];
          if (rows.isEmpty) {
            return const EmptyState(message: 'Queue is empty — all synced');
          }
          return ListView.builder(
            itemCount: rows.length,
            itemBuilder: (_, i) {
              final r = rows[i];
              final status = '${r['status'] ?? 'pending'}';
              return Card(
                margin: const EdgeInsets.symmetric(
                    horizontal: 16, vertical: 4),
                child: ListTile(
                  leading: Icon(
                    status == 'applied'
                        ? Icons.check_circle
                        : status == 'failed'
                            ? Icons.error
                            : Icons.schedule,
                    color: status == 'applied'
                        ? AppTheme.primary
                        : status == 'failed'
                            ? AppTheme.outStock
                            : AppTheme.lowStock,
                  ),
                  title: Text('${r['op'] ?? ''}'),
                  subtitle: Text(
                    '${Fmt.dateTime(r['created_at'] as String?)}'
                    '${(r['last_error'] as String?)?.isNotEmpty == true ? ' · ${r['last_error']}' : ''}',
                  ),
                  trailing: Text(status),
                  onTap: () => _showPayload(context, r),
                ),
              );
            },
          );
        },
      ),
    );
  }

  void _showPayload(BuildContext context, Map<String, Object?> row) {
    String pretty = '${row['payload'] ?? ''}';
    try {
      pretty = const JsonEncoder.withIndent('  ')
          .convert(jsonDecode('${row['payload'] ?? '{}'}'));
    } catch (_) {}
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('${row['op'] ?? ''}'),
        content: SingleChildScrollView(
          child: SelectableText(pretty),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }
}

// ================================================================ AUDIT

class AuditScreen extends ConsumerWidget {
  const AuditScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authProvider);
    if (!auth.isAdmin && auth.role != 'auditor') {
      return const AppScaffold(
        title: 'Audit Log',
        body: EmptyState(message: 'Admins and auditors only'),
      );
    }
    final online = ref.watch(syncStatusProvider).online;
    return AppScaffold(
      title: 'Audit Log',
      body: online
          ? const _AuditOnline()
          : const EmptyState(
              message: 'Audit log requires an internet connection'),
    );
  }
}

class _AuditOnline extends ConsumerWidget {
  const _AuditOnline();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return FutureBuilder<List<dynamic>>(
      future: ref
          .read(apiServiceProvider)
          .get<List<dynamic>>('/audit-logs'),
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const Center(child: CircularProgressIndicator());
        }
        if (snap.hasError) {
          return Center(child: Text('Error: ${snap.error}'));
        }
        final rows = snap.data ?? const [];
        if (rows.isEmpty) {
          return const EmptyState(message: 'No audit entries');
        }
        return ListView.builder(
          itemCount: rows.length,
          itemBuilder: (_, i) {
            final r = Map<String, dynamic>.from(rows[i] as Map);
            return Card(
              margin: const EdgeInsets.symmetric(
                  horizontal: 16, vertical: 4),
              child: ListTile(
                dense: true,
                title: Text('${r['action'] ?? r['type'] ?? 'event'}'),
                subtitle: Text(
                  '${r['user'] ?? r['username'] ?? ''} · '
                  '${Fmt.dateTime(r['created_at'] as String?)}',
                ),
              ),
            );
          },
        );
      },
    );
  }
}
