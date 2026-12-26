import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert, ScrollView, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as Crypto from 'expo-crypto';
import { useQuery } from '../hooks';
import {
  all, get, exec, settingGet, settingSet, listCategories, listUnits, listWarehouses,
  loadSampleData, notifyDbChange,
} from '../db';
import { useLang } from '../i18n';
import { colors, fmtDate, today } from '../theme';
import {
  Screen, Card, Row, Muted, SectionTitle, ListRow, Empty, Loading,
  Field, Btn, ErrorBox, Confirm, AppHeader, Chip,
} from '../components';
import * as db from '../db';
import { syncService } from '../sync';

// ======================================================================
// Settings hub
// ======================================================================
export function SettingsScreen({ navigation }: any) {
  const nav = navigation;
  const { t, lang, setLang } = useLang();
  const [messName, setMessName] = useState('');
  const [messNameUr, setMessNameUr] = useState('');
  const [defaultPeople, setDefaultPeople] = useState('');
  const [messCode, setMessCode] = useState('');
  const [editingCode, setEditingCode] = useState(false);
  const [pinSet, setPinSet] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [msg, setMsg] = useState('');
  
  // Sync state
  const [syncEnabled, setSyncEnabled] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState('');
  const [lastSync, setLastSync] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [pendingChanges, setPendingChanges] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);

  useQuery(async () => {
    setMessName(await settingGet('mess_name'));
    setMessNameUr(await settingGet('mess_name_ur'));
    setDefaultPeople(await settingGet('default_people'));
    setMessCode(await settingGet('mess_code'));
    setPinSet(!!(await settingGet('pin_hash')));
    setSyncEnabled((await settingGet('sync_enabled')) === 'true');
    
    // Get initial sync status
    const status = await syncService.getDetailedStatus();
    setLastSync(status.lastSyncTime || '');
    setIsOnline(status.isOnline);
    setPendingChanges(status.pendingChanges);
    setSyncError(status.lastError);
    
    // Subscribe to sync status changes
    const unsubscribe = syncService.onStatusChange((s) => {
      setLastSync(s.lastSyncTime || '');
      setIsOnline(s.isOnline);
      setPendingChanges(s.pendingChanges);
      setSyncError(s.lastError);
    });
    
    return unsubscribe;
  }, []);

  const saveProfile = async () => {
    await settingSet('mess_name', messName);
    await settingSet('mess_name_ur', messNameUr);
    await settingSet('default_people', defaultPeople || '100');
    setMsg('Saved');
    setTimeout(() => setMsg(''), 1500);
  };

  const saveMessCode = async () => {
    if (!messCode.trim()) {
      Alert.alert('Invalid code', 'Mess code cannot be empty');
      return;
    }
    await settingSet('mess_code', messCode.trim().toUpperCase());
    setEditingCode(false);
    setMsg('Mess code saved - sync will reconnect');
    setTimeout(() => setMsg(''), 2000);
    // Reconnect sync with new code
    syncService.setMessCode(messCode.trim().toUpperCase());
  };

  const copyMessCode = async () => {
    await Clipboard.setStringAsync(messCode);
    setMsg('Mess code copied!');
    setTimeout(() => setMsg(''), 1500);
  };

  const setPin = async () => {
    if (newPin.length < 4) { setPinErr('PIN must be at least 4 digits'); return; }
    if (newPin !== confirmPin) { setPinErr('PINs do not match'); return; }
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `mm:${newPin}`);
    await settingSet('pin_hash', hash);
    setPinSet(true); setShowPin(false); setNewPin(''); setConfirmPin(''); setPinErr('');
  };

  const removePin = async () => {
    await settingSet('pin_hash', '');
    setPinSet(false);
  };

  const toggleSync = async () => {
    const newState = !syncEnabled;
    await settingSet('sync_enabled', newState.toString());
    setSyncEnabled(newState);
    setMsg(newState ? 'Sync enabled' : 'Sync disabled');
    setTimeout(() => setMsg(''), 1500);
    
    if (newState && messCode) {
      syncService.setMessCode(messCode);
      // Mark as source device and upload existing data on first sync enable
      setSyncing(true);
      setSyncStatus('Uploading existing data...');
      try {
        await syncService.markAsSourceDevice();
        await syncService.uploadExistingData();
        await syncService.manualSync();
      } catch (e: any) {
        setSyncError(e?.message || 'Upload failed');
      } finally {
        setSyncing(false);
        setSyncStatus('');
      }
    }
  };

  const manualSync = async () => {
    if (!messCode) {
      Alert.alert('Sync code required', 'Please set a sync code first');
      return;
    }
    
    setSyncing(true);
    setSyncStatus('Syncing...');
    setSyncError(null);
    
    try {
      await syncService.manualSync();
      setMsg('Sync successful');
    } catch (e: any) {
      setMsg('Sync failed: ' + (e?.message || e));
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncStatus(''), 3000);
      setTimeout(() => setMsg(''), 3000);
    }
  };

  const resetAll = () => {
    Alert.alert('Reset all data?', 'This permanently deletes ALL local data. Export a backup first.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Reset', style: 'destructive', onPress: async () => {
        const tables = ['notes','meal_returns','meal_consumptions','meal_dishes','meals',
          'meal_plan_dishes','meal_plans','recipe_ingredients','recipes','stock_transfers',
          'stock_adjustments','wastage','stock_issue_items','stock_issues','receipt_items',
          'receipts','stock_movements','stock_balances','items','categories','units',
          'warehouses','app_settings','meta'];
        for (const t of tables) await exec(`delete from ${t}`).catch(() => {});
        notifyDbChange();
      }},
    ]);
  };

  return (
    <Screen>
      <AppHeader title={t('settings')} onBack />
      {msg ? <Muted style={{ color: colors.primary, fontWeight: '700' }}>{msg}</Muted> : null}

      <SectionTitle>{t('messName')}</SectionTitle>
      <Card>
        <Field label="Mess name (English)" value={messName} onChange={setMessName} />
        <Field label="Mess name (اردو)" value={messNameUr} onChange={setMessNameUr} />
        <Field label={t('defaultPeople')} value={defaultPeople} onChange={setDefaultPeople} keyboard="numeric" />
        <Btn small label={t('save')} icon="checkmark" onPress={saveProfile} />
      </Card>

      <SectionTitle>Sync Code</SectionTitle>
      <Card>
        <Muted>Use this code to sync data between devices. Both devices must have the same code.</Muted>
        {editingCode ? (
          <View style={{ flexDirection: 'row', marginTop: 10 }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <TextInput
                style={s.input}
                placeholder="Enter sync code"
                value={messCode}
                onChangeText={setMessCode}
                autoCapitalize="characters"
                autoCorrect={false}
              />
            </View>
            <Btn small label="Save" onPress={saveMessCode} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10 }}>
            <View style={{ flex: 1, backgroundColor: colors.primaryLight, padding: 12, borderRadius: 10 }}>
              <Text style={{ fontWeight: '700', fontSize: 18, color: colors.text, letterSpacing: 2 }}>
                {messCode || 'No code set'}
              </Text>
            </View>
            <TouchableOpacity style={{ marginLeft: 8 }} onPress={copyMessCode}>
              <Ionicons name="copy-outline" size={24} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={{ marginLeft: 8 }} onPress={() => setEditingCode(true)}>
              <Ionicons name="create-outline" size={24} color={colors.primary} />
            </TouchableOpacity>
          </View>
        )}
      </Card>

      <SectionTitle>Data Synchronization</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name={isOnline ? 'wifi' : 'wifi-outline'} size={20} color={isOnline ? colors.primary : colors.muted} />
            <Muted style={{ marginLeft: 8 }}>{isOnline ? 'Online' : 'Offline'}</Muted>
          </View>
          <TouchableOpacity 
            style={{ flexDirection: 'row', alignItems: 'center' }}
            onPress={toggleSync}
          >
            <View style={{ 
              width: 44, height: 24, borderRadius: 12, backgroundColor: syncEnabled ? colors.primary : colors.border,
              justifyContent: 'center', paddingHorizontal: 2
            }}>
              <View style={{ 
                width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff',
                transform: [{ translateX: syncEnabled ? 20 : 0 }]
              }} />
            </View>
            <Muted style={{ marginLeft: 8 }}>{syncEnabled ? 'Enabled' : 'Disabled'}</Muted>
          </TouchableOpacity>
        </View>
        
        {syncEnabled && (
          <>
            <Muted style={{ marginBottom: 4 }}>
              Last sync: {lastSync ? fmtDate(lastSync.slice(0, 10)) + ' ' + lastSync.slice(11, 16) : 'Never'}
            </Muted>
            {pendingChanges > 0 && (
              <Muted style={{ color: colors.orange, marginBottom: 4 }}>
                {pendingChanges} pending change{pendingChanges > 1 ? 's' : ''}
              </Muted>
            )}
            {syncError && (
              <Muted style={{ color: colors.red, marginBottom: 8 }}>
                Error: {syncError}
              </Muted>
            )}
            {syncStatus ? (
              <Muted style={{ color: syncStatus.includes('failed') ? colors.red : colors.primary, marginBottom: 8 }}>
                {syncStatus}
              </Muted>
            ) : null}
            <Btn 
              small 
              label={syncing ? 'Syncing...' : 'Sync Now'} 
              icon="refresh-outline" 
              onPress={manualSync}
              disabled={syncing || !isOnline}
            />
          </>
        )}
        
        {!syncEnabled && (
          <Muted>Enable sync to synchronize data across devices with the same sync code.</Muted>
        )}
      </Card>

      <SectionTitle>{t('language')}</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row' }}>
          {(['en', 'ur'] as const).map(l => (
            <TouchableOpacity key={l} style={[s.langBtn, lang === l && { backgroundColor: colors.primary }]}
              onPress={() => setLang(l)}>
              <Text style={{ fontWeight: '700', color: lang === l ? '#fff' : colors.text }}>
                {l === 'en' ? 'English' : 'اردو'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Muted>Urdu switches the app to right-to-left layout.</Muted>
      </Card>

      <SectionTitle>Inventory setup</SectionTitle>
      <Card>
        <ListRow icon="grid-outline" title={t('categories')} sub="Ration & note categories"
          onPress={() => nav.navigate('Categories')} />
        <ListRow icon="scale-outline" title={t('units')} sub="Measurement units"
          onPress={() => nav.navigate('Units')} />
        <ListRow icon="business-outline" title={t('warehouses')} sub="Storage locations"
          onPress={() => nav.navigate('Warehouses')} />
      </Card>

      <SectionTitle>{t('pinLock')}</SectionTitle>
      <Card>
        {pinSet ? (
          <>
            <Muted>PIN lock is ON — app asks for PIN on start.</Muted>
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Btn small outline label={t('removePin')} color={colors.red}
                  onPress={removePin} />
              </View>
            </View>
          </>
        ) : showPin ? (
          <>
            <Field label="New PIN (4+ digits)" value={newPin} onChange={setNewPin}
              keyboard="numeric" secure />
            <Field label="Confirm PIN" value={confirmPin} onChange={setConfirmPin}
              keyboard="numeric" secure />
            <ErrorBox text={pinErr} />
            <View style={{ flexDirection: 'row' }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Btn small label={t('save')} onPress={setPin} />
              </View>
              <View style={{ flex: 1 }}>
                <Btn small outline label={t('cancel')} onPress={() => setShowPin(false)} />
              </View>
            </View>
          </>
        ) : (
          <Btn small outline label={t('setPin')} icon="lock-closed-outline"
            onPress={() => setShowPin(true)} />
        )}
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card>
        <ListRow icon="document-text-outline" title={t('reports')} sub="Quantity-based reports & CSV"
          onPress={() => nav.navigate('Reports')} />
        <ListRow icon="cloud-upload-outline" title={t('backup')} sub="Export / restore full database"
          onPress={() => nav.navigate('Backup')} />
        <ListRow icon="download-outline" title={t('sampleData')} sub="Load demo items & recipes (only if empty)"
          onPress={async () => { await loadSampleData(); setMsg('Sample data loaded'); setTimeout(() => setMsg(''), 1500); }} />
        <ListRow icon="refresh-outline" title={t('resetData')} sub="Erase everything (confirm required)"
          iconColor={colors.red} onPress={resetAll} />
      </Card>

      <SectionTitle>{t('about')}</SectionTitle>
      <Card>
        <Muted>Masjid Mess Manager v2.0 — fully offline ration & meal manager.</Muted>
        <Muted>SQLite local database · no internet required.</Muted>
      </Card>
    </Screen>
  );
}

// ======================================================================
// Categories manager
// ======================================================================
export function CategoriesScreen() {
  const { t } = useLang();
  const [type, setType] = useState<'item' | 'note'>('item');
  const [name, setName] = useState('');
  const [nameUr, setNameUr] = useState('');
  const cats = useQuery<any[]>(() => listCategories(type), [type]);

  const add = async () => {
    if (!name.trim()) return;
    await exec(`insert into categories(id,type,name,name_ur) values(?,?,?,?)`,
      [`cat-${Date.now()}`, type, name.trim(), nameUr || null]);
    setName(''); setNameUr(''); notifyDbChange();
  };

  return (
    <Screen>
      <AppHeader title={t('categories')} onBack />
      <View style={{ flexDirection: 'row', marginBottom: 10 }}>
        <Chip label="Ration" active={type === 'item'} onPress={() => setType('item')} />
        <Chip label="Notes" active={type === 'note'} onPress={() => setType('note')} />
      </View>
      <Card>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 2, marginRight: 8 }}>
            <TextInput style={s.input} placeholder="New category name" value={name}
              onChangeText={setName} />
          </View>
          <View style={{ flex: 2, marginRight: 8 }}>
            <TextInput style={s.input} placeholder="اردو (optional)" value={nameUr}
              onChangeText={setNameUr} />
          </View>
          <TouchableOpacity style={s.addBtn} onPress={add}>
            <Ionicons name="add" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </Card>
      <Card>
        {(cats.data ?? []).map(c => (
          <Row key={c.id} style={{ justifyContent: 'space-between', paddingVertical: 8,
            borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View>
              <Text style={{ fontWeight: '700', color: colors.text }}>{c.name}</Text>
              {c.name_ur ? <Muted>{c.name_ur}</Muted> : null}
            </View>
            <TouchableOpacity onPress={() => Alert.alert('Delete category?', 'Items keep their data; only the label is removed.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete', style: 'destructive', onPress: async () => {
                await exec(`delete from categories where id=?`, [c.id]);
                notifyDbChange();
              }},
            ])}>
              <Ionicons name="trash-outline" size={17} color={colors.red} />
            </TouchableOpacity>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}

// ======================================================================
// Units & warehouses managers (simple lists + add)
// ======================================================================
export function UnitsScreen() {
  const { t } = useLang();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const units = useQuery<any[]>(() => listUnits(), []);
  const add = async () => {
    if (!name.trim() || !code.trim()) return;
    await exec(`insert into units(id,code,name,name_ur,base_unit,conversion_factor) values(?,?,?,?,?,1)`,
      [`u-${Date.now()}`, code.trim(), name.trim(), null, code.trim()]);
    setName(''); setCode(''); notifyDbChange();
  };
  return (
    <Screen>
      <AppHeader title={t('units')} onBack />
      <Card>
        <View style={{ flexDirection: 'row' }}>
          <TextInput style={[s.input, { flex: 1, marginRight: 8 }]} placeholder="Name (e.g. Kilogram)"
            value={name} onChangeText={setName} />
          <TextInput style={[s.input, { width: 90 }]} placeholder="kg" value={code}
            onChangeText={setCode} />
          <TouchableOpacity style={s.addBtn} onPress={add}>
            <Ionicons name="add" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </Card>
      <Card>
        {(units.data ?? []).map(u => (
          <Row key={u.id} style={{ justifyContent: 'space-between', paddingVertical: 8 }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{u.name}</Text>
            <Muted>{u.code}{u.name_ur ? ` · ${u.name_ur}` : ''}</Muted>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}

export function WarehousesScreen() {
  const { t } = useLang();
  const [name, setName] = useState('');
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  const add = async () => {
    if (!name.trim()) return;
    await exec(`insert into warehouses(id,name,name_ur,is_active) values(?,?,?,1)`,
      [`wh-${Date.now()}`, name.trim(), null]);
    setName(''); notifyDbChange();
  };
  const archive = async (id: string) => {
    await exec(`update warehouses set is_active=0 where id=?`, [id]);
    notifyDbChange();
  };
  return (
    <Screen>
      <AppHeader title={t('warehouses')} onBack />
      <Card>
        <View style={{ flexDirection: 'row' }}>
          <TextInput style={[s.input, { flex: 1, marginRight: 8 }]} placeholder="Location name (e.g. Kitchen Store)"
            value={name} onChangeText={setName} />
          <TouchableOpacity style={s.addBtn} onPress={add}>
            <Ionicons name="add" size={20} color="#fff" />
          </TouchableOpacity>
        </View>
      </Card>
      <Card>
        {(whs.data ?? []).map(w => (
          <Row key={w.id} style={{ justifyContent: 'space-between', paddingVertical: 8 }}>
            <Text style={{ fontWeight: '700', color: colors.text }}>{w.name}</Text>
            <TouchableOpacity onPress={() => archive(w.id)}>
              <Ionicons name="archive-outline" size={17} color={colors.orange} />
            </TouchableOpacity>
          </Row>
        ))}
      </Card>
    </Screen>
  );
}

// ======================================================================
// Backup & restore — full JSON export/import of every table
// ======================================================================
const BACKUP_TABLES = [
  'app_settings', 'meta', 'categories', 'units', 'warehouses', 'items',
  'stock_balances', 'stock_movements', 'receipts', 'receipt_items',
  'stock_issues', 'stock_issue_items', 'wastage', 'stock_adjustments',
  'stock_transfers', 'recipes', 'recipe_ingredients', 'meal_plans',
  'meal_plan_dishes', 'meals', 'meal_dishes', 'meal_consumptions',
  'meal_returns', 'notes',
];

export async function exportBackup(): Promise<string> {
  const dump: Record<string, any[]> = {};
  for (const t of BACKUP_TABLES) {
    dump[t] = await all(`select * from ${t}`).catch(() => []);
  }
  return JSON.stringify({ app: 'mess-manager', version: 2, created_at: new Date().toISOString(), data: dump });
}

export async function importBackup(json: string) {
  const parsed = JSON.parse(json);
  const dump = parsed?.data;
  if (!dump || typeof dump !== 'object') throw new Error('Invalid backup file');
  const d = db.getDb();
  await db.tx(async () => {
    for (const t of BACKUP_TABLES) {
      await exec(`delete from ${t}`).catch(() => {});
    }
    for (const t of BACKUP_TABLES) {
      const rows = dump[t];
      if (!Array.isArray(rows)) continue;
      for (const row of rows) {
        const keys = Object.keys(row);
        if (!keys.length) continue;
        await exec(
          `insert into ${t}(${keys.join(',')}) values(${keys.map(() => '?').join(',')})`,
          keys.map(k => row[k] ?? null));
      }
    }
  });
  notifyDbChange();
}

export function BackupScreen() {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [lastBackup, setLastBackup] = useState('');
  const [msg, setMsg] = useState('');

  useQuery(async () => { setLastBackup(await settingGet('last_backup_at')); return null; }, []);

  const doBackup = async () => {
    setBusy(true); setMsg('');
    try {
      const json = await exportBackup();
      const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
      const path = `${dir}mess-backup-${today()}.json`;
      await FileSystem.writeAsStringAsync(path, json);
      const stamp = new Date().toISOString();
      await settingSet('last_backup_at', stamp);
      setLastBackup(stamp);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: 'Save backup' });
      }
      setMsg('Backup created');
    } catch (e: any) { setMsg('Backup failed: ' + (e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const doRestore = async () => {
    setBusy(true); setMsg('');
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) { setBusy(false); return; }
      const text = await FileSystem.readAsStringAsync(res.assets[0].uri);
      // safety: snapshot current data as a recovery backup before replacing
      const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
      try {
        const recovery = await exportBackup();
        await FileSystem.writeAsStringAsync(
          `${dir}mess-recovery-${Date.now()}.json`, recovery);
      } catch {}
      Alert.alert('Restore backup?', 'Current data will be replaced by the backup contents.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', style: 'destructive', onPress: async () => {
          try {
            await importBackup(text);
            setMsg('Restore complete — restart the app to be safe');
          } catch (e: any) { setMsg('Restore failed: ' + (e?.message ?? e)); }
          setBusy(false);
        }},
      ]);
    } catch (e: any) { setMsg('Restore failed: ' + (e?.message ?? e)); setBusy(false); }
  };

  return (
    <Screen>
      <AppHeader title={t('backup')} onBack />
      <Card>
        <Muted>Last backup: {lastBackup ? fmtDate(lastBackup.slice(0, 10)) + ' ' + lastBackup.slice(11, 16) : 'never'}</Muted>
        <ErrorBox text={msg && msg.includes('failed') ? msg : null} />
        {msg && !msg.includes('failed') ? <Muted style={{ color: colors.primary }}>{msg}</Muted> : null}
        <View style={{ marginTop: 10 }}>
          <Btn label={busy ? 'Working…' : t('createBackup')} icon="cloud-upload-outline"
            onPress={doBackup} disabled={busy} />
          <Btn outline label={t('restoreBackup')} icon="cloud-download-outline"
            color={colors.primaryDark} onPress={doRestore} disabled={busy} />
        </View>
        <Muted style={{ marginTop: 8 }}>
          Backups are plain JSON files containing all records — store them safely (Drive, USB, another phone).
        </Muted>
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  langBtn: { flex: 1, paddingVertical: 12, borderRadius: 10, alignItems: 'center',
    marginHorizontal: 4, backgroundColor: colors.primaryLight },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 15,
    backgroundColor: colors.card, color: colors.text },
  addBtn: { width: 44, height: 44, borderRadius: 10, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center' },
});
