import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../auth';
import { useSync } from '../sync';
import { colors } from '../theme';
import { Screen, Card, Row, Muted, Title, Badge, ListRow } from '../components';

export default function MoreScreen() {
  const nav = useNavigation<any>();
  const { user, org, logout } = useAuth();
  const sync = useSync();
  const isAdmin = user?.role === 'admin';

  const confirmLogout = () => {
    Alert.alert('Sign out', 'Sign out of Mess Manager?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => logout() },
    ]);
  };

  const groups: { title: string; items: { label: string; icon: any; route?: string; onPress?: () => void; admin?: boolean }[] }[] = [
    {
      title: 'Stock & Operations',
      items: [
        { label: 'Receive Stock (Purchase)', icon: 'cart-outline', route: 'NewPurchase' },
        { label: 'Stock Issues', icon: 'arrow-up-circle-outline', route: 'Issues' },
        { label: 'Wastage', icon: 'trash-outline', route: 'WastageList' },
        { label: 'Stock Checks', icon: 'checkbox-outline', route: 'Adjustments' },
        { label: 'Transfers', icon: 'swap-horizontal-outline', route: 'Transfers' },
        { label: 'Shopping List', icon: 'list-outline', route: 'ShoppingList' },
      ],
    },
    {
      title: 'Money',
      items: [
        { label: 'Expenses', icon: 'cash-outline', route: 'Expenses' },
        { label: 'Budgets', icon: 'wallet-outline', route: 'Budgets' },
        { label: 'Suppliers', icon: 'business-outline', route: 'Suppliers' },
        { label: 'Reports', icon: 'bar-chart-outline', route: 'Reports' },
      ],
    },
    {
      title: 'System',
      items: [
        { label: 'Notifications', icon: 'notifications-outline', route: 'Notifications' },
        { label: 'Users', icon: 'people-outline', route: 'Users', admin: true },
        { label: 'Audit Log', icon: 'document-text-outline', route: 'Audit', admin: true },
        { label: 'Settings', icon: 'settings-outline', route: 'Settings' },
        { label: 'Sync Queue', icon: 'cloud-upload-outline', route: 'SyncQueue' },
      ],
    },
  ];

  return (
    <Screen>
      {/* profile card */}
      <Card style={{ backgroundColor: colors.primaryDark, flexDirection: 'row', alignItems: 'center' }}>
        <View style={s.avatar}>
          <Text style={s.avatarText}>{(user?.display_name ?? user?.username ?? '?')[0].toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>{user?.display_name ?? user?.username}</Text>
          <Muted style={{ color: 'rgba(255,255,255,0.75)' }}>{user?.role} · {org?.name}</Muted>
        </View>
        <Badge text={sync.online ? 'ONLINE' : 'OFFLINE'} color="#fff"
          bg={sync.online ? colors.primary : colors.orange} />
      </Card>

      {groups.map(g => (
        <View key={g.title}>
          <Text style={s.groupTitle}>{g.title}</Text>
          <Card style={{ paddingVertical: 4 }}>
            {g.items.filter(i => !i.admin || isAdmin).map((i, idx, arr) => (
              <ListRow key={i.label} icon={i.icon} iconColor={colors.primary}
                title={i.label}
                onPress={() => i.route && nav.navigate(i.route)} />
            ))}
          </Card>
        </View>
      ))}

      <TouchableOpacity style={s.logout} onPress={confirmLogout}>
        <Ionicons name="log-out-outline" size={20} color={colors.red} />
        <Text style={{ color: colors.red, fontWeight: '700', marginLeft: 8, fontSize: 15 }}>Sign Out</Text>
      </TouchableOpacity>
      <Muted style={{ textAlign: 'center', marginTop: 10 }}>Mess Manager v1.0</Muted>
    </Screen>
  );
}

const s = StyleSheet.create({
  avatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 22 },
  groupTitle: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase',
    letterSpacing: 0.6, marginTop: 14, marginBottom: 6, marginLeft: 4 },
  logout: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.card, borderRadius: 12, padding: 14, marginTop: 18 },
});
