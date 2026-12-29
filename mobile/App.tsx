// ============================================================================
// Mustafai Mess Manager - Main Application Entry Point
// ============================================================================
// This is the root component that sets up navigation, database initialization,
// sync service, and the overall app structure.

import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, AppState } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

// Database and sync services
import { initDb, settingGet } from './src/db';
import { syncService } from './src/sync';

// Internationalization and UI components
import { LangProvider, useLang } from './src/i18n';
import LockScreen from './src/LockScreen';
import { colors } from './src/theme';

// Screen imports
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
import WeeklyPlannerScreen from './src/screens/WeeklyPlannerScreen';

// Navigation stack configurations
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

/**
 * Splash Screen
 * Displayed while the app initializes database and checks for PIN lock
 */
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

/**
 * Bottom Tab Navigator
 * Main navigation between the 5 core app sections
 */
function Tabs() {
  const { t } = useLang();
  // Icon mapping for each tab
  const icons: Record<string, keyof typeof Ionicons.glyphMap> = {
    HomeTab: 'home', StockTab: 'cube', ActivityTab: 'repeat',
    MealsTab: 'restaurant', NotesTab: 'document-text',
  };
  // Label mapping for each tab (localized)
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

/**
 * Root Component
 * Manages app initialization: database setup, PIN lock, and sync service
 */
function Root() {
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);

  useEffect(() => {
    // Initialize SQLite database on app startup
    initDb()
      .then(async () => {
        // Check if PIN lock is enabled
        const pin = await settingGet('pin_hash').catch(() => '');
        setPinRequired(!!pin);
        setUnlocked(!pin);
        setDbReady(true);

        // Initialize sync service with unique mess code (non-blocking)
        // Only start sync if explicitly enabled by user
        const messCode = await settingGet('mess_code').catch(() => '');
        const syncEnabled = await settingGet('sync_enabled').catch(() => 'false');
        
        console.log('App: startup - messCode=', messCode, 'syncEnabled=', syncEnabled);
        
        if (syncEnabled === 'true' && messCode) {
          syncService.setMessCode(messCode);
          console.log('App: sync service initialized with messCode=', messCode);
          // Trigger initial sync on app startup
          syncService.manualSync().catch(e => console.error('Initial sync failed:', e));
        }
      })
      .catch(e => { console.error('initDb failed', e); setDbError(String(e)); setDbReady(true); });

    // Listen for app state changes (foreground/background)
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active' && dbReady) {
        // App came to foreground, trigger sync if enabled
        settingGet('sync_enabled').then(syncEnabled => {
          if (syncEnabled === 'true') {
            syncService.manualSync().catch(e => console.error('Foreground sync failed:', e));
          }
        }).catch(() => {});
      }
    });

    return () => subscription.remove();
  }, []);

  // Show splash screen while loading
  if (!dbReady) return <Splash />;
  // Show error screen if database fails to initialize
  if (dbError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }}>Database failed to open</Text>
        <Text style={{ color: 'rgba(255,255,255,0.8)', marginTop: 8, textAlign: 'center' }}>{dbError}</Text>
      </View>
    );
  }
  // Show PIN lock screen if PIN is set and not unlocked
  if (pinRequired && !unlocked) {
    return <LockScreen onUnlock={() => setUnlocked(true)} />;
  }

  // Main navigation stack
  return (
    <View style={{ flex: 1 }}>
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Main" component={Tabs} />
          {/* stock screens */}
          <Stack.Screen name="ItemDetail" component={ItemDetailScreen} />
          <Stack.Screen name="ItemForm" component={ItemFormScreen} />
          {/* receipts & issues screens */}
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
          {/* meals screens */}
          <Stack.Screen name="RecipeForm" component={RecipeFormScreen} />
          <Stack.Screen name="WeeklyTemplateEdit" component={WeeklyTemplateEditScreen} />
          <Stack.Screen name="WeeklyPlanner" component={WeeklyPlannerScreen} />
          {/* settings & reports screens */}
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

/**
 * Main App Component
 * Wraps the app with safe area provider, language provider, and status bar
 */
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
