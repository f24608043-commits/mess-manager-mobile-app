import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { initDb, settingGet } from './src/db';
import { syncService } from './src/sync';
import { LangProvider, useLang } from './src/i18n';
import LockScreen from './src/LockScreen';
import { colors } from './src/theme';
import HomeScreen from './src/screens/HomeScreen';
import ActivityScreen from './src/screens/ActivityScreens';
import NotesScreen from './src/screens/NotesScreens';
import { StockListScreen, ItemDetailScreen, ItemFormScreen } from './src/screens/StockScreens';
import {
  ReceiptListScreen, ReceiptDetailScreen, ReceiptFormScreen,
  IssueFormScreen, IssuesScreen, WastageFormScreen, WastageListScreen,
  VerifyStockScreen, TransfersScreen, ShoppingListScreen,
} from './src/screens/OpsScreens';
import MealsScreen, { RecipeFormScreen, WeeklyTemplateEditScreen } from './src/screens/MealsScreens';
import {
  SettingsScreen, CategoriesScreen, UnitsScreen, WarehousesScreen, BackupScreen,
} from './src/screens/SettingsScreens';
import { ReportsScreen } from './src/screens/ReportScreens';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

function Splash() {
  const { t } = useLang();
  return (
    <View style={{ flex: 1, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="restaurant" size={64} color="#fff" />
      <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800', marginTop: 12 }}>{t('appName')}</Text>
      <Text style={{ color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>Loading…</Text>
    </View>
  );
}

function Tabs() {
  const { t } = useLang();
  const icons: Record<string, keyof typeof Ionicons.glyphMap> = {
    HomeTab: 'home', StockTab: 'cube', ActivityTab: 'repeat',
    MealsTab: 'restaurant', NotesTab: 'document-text',
  };
  const labels: Record<string, string> = {
    HomeTab: t('home'), StockTab: t('stock'), ActivityTab: t('activity'),
    MealsTab: t('meals'), NotesTab: t('notes'),
  };
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { height: 62, paddingBottom: 8, paddingTop: 6, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarIcon: ({ color, size }) => (
          <Ionicons name={icons[route.name] ?? 'ellipse'} size={size} color={color} />
        ),
      })}>
      <Tab.Screen name="HomeTab" component={HomeScreen} options={{ title: labels.HomeTab, tabBarLabel: labels.HomeTab }} />
      <Tab.Screen name="StockTab" component={StockListScreen} options={{ title: labels.StockTab, tabBarLabel: labels.StockTab }} />
      <Tab.Screen name="ActivityTab" component={ActivityScreen} options={{ title: labels.ActivityTab, tabBarLabel: labels.ActivityTab }} />
      <Tab.Screen name="MealsTab" component={MealsScreen} options={{ title: labels.MealsTab, tabBarLabel: labels.MealsTab }} />
      <Tab.Screen name="NotesTab" component={NotesScreen} options={{ title: labels.NotesTab, tabBarLabel: labels.NotesTab }} />
    </Tab.Navigator>
  );
}

function Root() {
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);

  useEffect(() => {
    initDb()
      .then(async () => {
        const pin = await settingGet('pin_hash').catch(() => '');
        setPinRequired(!!pin);
        setUnlocked(!pin);
        setDbReady(true);
        
        // Initialize sync service with unique mess code
        const messCode = await settingGet('mess_code').catch(() => '');
        syncService.setMessCode(messCode || 'default-mess');
      })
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
  if (pinRequired && !unlocked) {
    return <LockScreen onUnlock={() => setUnlocked(true)} />;
  }

  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Main" component={Tabs} />
          {/* stock */}
          <Stack.Screen name="ItemDetail" component={ItemDetailScreen} />
          <Stack.Screen name="ItemForm" component={ItemFormScreen} />
          {/* receipts & issues */}
          <Stack.Screen name="Receipts" component={ReceiptListScreen} />
          <Stack.Screen name="ReceiptDetail" component={ReceiptDetailScreen} />
          <Stack.Screen name="ReceiptForm" component={ReceiptFormScreen} />
          <Stack.Screen name="Issues" component={IssuesScreen} />
          <Stack.Screen name="IssueForm" component={IssueFormScreen} />
          <Stack.Screen name="WastageForm" component={WastageFormScreen} />
          <Stack.Screen name="WastageList" component={WastageListScreen} />
          <Stack.Screen name="VerifyStock" component={VerifyStockScreen} />
          <Stack.Screen name="Transfers" component={TransfersScreen} />
          <Stack.Screen name="ShoppingList" component={ShoppingListScreen} />
          {/* meals */}
          <Stack.Screen name="RecipeForm" component={RecipeFormScreen} />
          <Stack.Screen name="WeeklyTemplateEdit" component={WeeklyTemplateEditScreen} />
          {/* settings & reports */}
          <Stack.Screen name="Settings" component={SettingsScreen} />
          <Stack.Screen name="Categories" component={CategoriesScreen} />
          <Stack.Screen name="Units" component={UnitsScreen} />
          <Stack.Screen name="Warehouses" component={WarehousesScreen} />
          <Stack.Screen name="Reports" component={ReportsScreen} />
          <Stack.Screen name="Backup" component={BackupScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <LangProvider>
        <StatusBar style="light" />
        <Root />
      </LangProvider>
    </SafeAreaProvider>
  );
}
