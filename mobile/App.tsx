import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthProvider, useAuth } from './src/auth';
import { SyncProvider, useSync } from './src/sync';
import { colors } from './src/theme';
import { initDb } from './src/db';
import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';
import { StockListScreen, AddItemScreen, ItemDetailScreen } from './src/screens/StockScreens';
import { PurchaseListScreen, NewPurchaseScreen, PurchaseDetailScreen } from './src/screens/PurchaseScreens';
import MealsScreen, { PrepareMealScreen, RecipeEditorScreen } from './src/screens/MealsScreens';
import MoreScreen from './src/screens/MoreScreen';
import {
  IssueStockScreen, WastageScreen, WastageListScreen, AdjustmentScreen,
  AdjustmentsScreen, TransfersScreen, ShoppingListScreen, IssuesScreen,
} from './src/screens/OpsScreens';
import { ExpensesScreen, BudgetsScreen } from './src/screens/FinanceScreens';
import {
  SuppliersScreen, SupplierDetailScreen, UsersScreen, NotificationsScreen,
  AuditScreen, SettingsScreen, SyncQueueScreen,
} from './src/screens/AdminScreens';
import { ReportsHubScreen, ReportViewScreen } from './src/screens/ReportScreens';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function SyncBanner() {
  const sync = useSync();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (sync.statusLabel === 'All changes synced') {
      const t = setTimeout(() => setVisible(false), 2500);
      return () => clearTimeout(t);
    }
    setVisible(true);
  }, [sync.statusLabel]);
  if (!visible) return null;
  const bg = !sync.online ? colors.orange : sync.syncing ? colors.blue : sync.failed ? colors.red : colors.primaryDark;
  return (
    <View style={[b.wrap, { bottom: insets.bottom + 4, backgroundColor: bg }]}>
      <Ionicons name={!sync.online ? 'cloud-offline' : sync.syncing ? 'sync' : 'cloud-done'} size={14} color="#fff" />
      <Text style={b.text}>{sync.statusLabel}</Text>
    </View>
  );
}

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { height: 62, paddingBottom: 8, paddingTop: 6, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarIcon: ({ color, size }) => {
          const icons: Record<string, keyof typeof Ionicons.glyphMap> = {
            HomeTab: 'home', StockTab: 'cube', PurchasesTab: 'cart', MealsTab: 'restaurant', MoreTab: 'menu',
          };
          return <Ionicons name={icons[route.name] ?? 'ellipse'} size={size} color={color} />;
        },
      })}>
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: 'Home' }} />
      <Tab.Screen name="StockTab" component={StockListScreen} options={{ title: 'Stock' }} />
      <Tab.Screen name="PurchasesTab" component={PurchaseListScreen} options={{ title: 'Purchases' }} />
      <Tab.Screen name="MealsTab" component={MealsScreen} options={{ title: 'Meals' }} />
      <Tab.Screen name="MoreTab" component={MoreScreen} options={{ title: 'More' }} />
    </Tab.Navigator>
  );
}

function Root() {
  const { token, ready } = useAuth();

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="restaurant" size={64} color="#fff" />
        <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800', marginTop: 12 }}>Mess Manager</Text>
        <Text style={{ color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>Loading…</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {!token ? (
          <Stack.Screen name="Login" component={LoginScreen} />
        ) : (
          <>
            <Stack.Screen name="Main" component={Tabs} />
            {/* global stack screens reachable from any tab */}
            <Stack.Screen name="ItemDetail" component={ItemDetailScreen} options={{ headerShown: false }} />
            <Stack.Screen name="AddItem" component={AddItemScreen} />
            <Stack.Screen name="NewPurchase" component={NewPurchaseScreen} />
            <Stack.Screen name="PurchaseDetail" component={PurchaseDetailScreen} />
            <Stack.Screen name="IssueStock" component={IssueStockScreen} />
            <Stack.Screen name="Wastage" component={WastageScreen} />
            <Stack.Screen name="Adjustment" component={AdjustmentScreen} />
            <Stack.Screen name="PrepareMeal" component={PrepareMealScreen} />
            <Stack.Screen name="RecipeEditor" component={RecipeEditorScreen} />
            <Stack.Screen name="Issues" component={IssuesScreen} />
            <Stack.Screen name="WastageList" component={WastageListScreen} />
            <Stack.Screen name="Adjustments" component={AdjustmentsScreen} />
            <Stack.Screen name="Transfers" component={TransfersScreen} />
            <Stack.Screen name="ShoppingList" component={ShoppingListScreen} />
            <Stack.Screen name="Expenses" component={ExpensesScreen} />
            <Stack.Screen name="Budgets" component={BudgetsScreen} />
            <Stack.Screen name="Suppliers" component={SuppliersScreen} />
            <Stack.Screen name="SupplierDetail" component={SupplierDetailScreen} />
            <Stack.Screen name="Reports" component={ReportsHubScreen} />
            <Stack.Screen name="ReportView" component={ReportViewScreen} />
            <Stack.Screen name="Users" component={UsersScreen} />
            <Stack.Screen name="Notifications" component={NotificationsScreen} />
            <Stack.Screen name="Audit" component={AuditScreen} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
            <Stack.Screen name="SyncQueue" component={SyncQueueScreen} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
    <SyncBanner />
    </View>
  );
}

const b = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'center', borderRadius: 20,
    paddingVertical: 8, paddingHorizontal: 14 },
  text: { color: '#fff', fontWeight: '700', fontSize: 12, marginLeft: 6 },
});

function Splash() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="restaurant" size={64} color="#fff" />
      <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800', marginTop: 12 }}>Mess Manager</Text>
      <Text style={{ color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>Loading…</Text>
    </View>
  );
}

export default function App() {
  // Providers query SQLite on mount — the DB must exist before they render.
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  useEffect(() => {
    initDb()
      .then(() => setDbReady(true))
      .catch(e => { console.error('initDb failed', e); setDbError(String(e)); setDbReady(true); });
  }, []);

  if (!dbReady) return <Splash />;
  if (dbError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }}>Database failed to open</Text>
        <Text style={{ color: 'rgba(255,255,255,0.8)', marginTop: 8, textAlign: 'center' }}>{dbError}</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <SyncProvider>
          <StatusBar style="light" />
          <Root />
        </SyncProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
