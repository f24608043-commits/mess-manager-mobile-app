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
  loadSampleData, notifyDbChange, exportBackup as dbExportBackup, importBackup as dbImportBackup,
  checkForeignKeys,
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
  const [lastAttemptedSync, setLastAttemptedSync] = useState('');
  const [isOnline, setIsOnline] = useState(true);
  const [pendingChanges, setPendingChanges] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncMode, setSyncMode] = useState<'none' | 'create' | 'join'>('none');
  const [joinCode, setJoinCode] = useState('');
  const [messDevices, setMessDevices] = useState<any[]>([]);
  const [fkViolations, setFkViolations] = useState<any[]>([]);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [downloadedCount, setDownloadedCount] = useState(0);

  useQuery(async () => {
    const loadedMessName = await settingGet('mess_name');
    const loadedMessNameUr = await settingGet('mess_name_ur');
    const loadedDefaultPeople = await settingGet('default_people');
    const loadedMessCode = await settingGet('mess_code');
    const loadedPinHash = await settingGet('pin_hash');
    const loadedSyncEnabled = await settingGet('sync_enabled');
    
    console.log('Settings: loaded from app_settings - messCode=', loadedMessCode, 'syncEnabled=', loadedSyncEnabled);
    
    setMessName(loadedMessName);
    setMessNameUr(loadedMessNameUr);
    setDefaultPeople(loadedDefaultPeople);
    setMessCode(loadedMessCode);
    setPinSet(!!loadedPinHash);
    setSyncEnabled(loadedSyncEnabled === 'true');
    
    // Get initial sync status
    const status = await syncService.getDetailedStatus();
    const syncState = await db.getSyncState();
    const formatLastSync = (dateStr: string | null) => {
      if (!dateStr) return 'Never';
      try {
        return new Date(dateStr).toLocaleString();
      } catch {
        return 'Never';
      }
    };
    setLastSync(formatLastSync(status.lastSyncTime));
    setLastAttemptedSync(formatLastSync(syncState?.last_attempted_sync_at || null));
    setIsOnline(status.isOnline);
    setPendingChanges(status.pendingChanges);
    setSyncError(status.lastError);
    
    // Subscribe to sync status changes
    const unsubscribe = syncService.onStatusChange(async (s) => {
      setLastSync(formatLastSync(s.lastSyncTime));
      setIsOnline(s.isOnline);
      setPendingChanges(s.pendingChanges);
      setSyncError(s.lastError);
      const updatedSyncState = await db.getSyncState();
      setLastAttemptedSync(formatLastSync(updatedSyncState?.last_attempted_sync_at || null));
    });
    
    // Load mess devices if sync is enabled
    if (syncEnabled && messCode) {
      setMessDevices(await syncService.getMessDevices());
    }
    
    // Subscribe to data changes to refresh device list
    const dataUnsubscribe = syncService.onDataChange(async () => {
      if (syncEnabled && messCode) {
        setMessDevices(await syncService.getMessDevices());
      }
    });
    
    return () => {
      unsubscribe();
      dataUnsubscribe();
    };
  }, []);

  const saveProfile = async () => {
    await settingSet('mess_name', messName);
    await settingSet('mess_name_ur', messNameUr);
    await settingSet('default_people', defaultPeople || '100');
    setMsg('Saved');
    setTimeout(() => setMsg(''), 1500);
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

  const createMess = async () => {
    // Auto-generate code if not set
    let code = messCode;
    if (!code) {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      code = 'M';
      for (let i = 0; i < 6; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
      }
    }
    
    Alert.alert(
      'Create New Mess',
      `This will upload all your existing data to the cloud. Share your sync code "${code}" with other devices to let them join.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Create', style: 'default', onPress: async () => {
          // Save mess code and enable sync immediately - survives app restart
          await settingSet('mess_code', code);
          await settingSet('sync_enabled', 'true');
          setMessCode(code);
          setSyncEnabled(true);
          setSyncMode('none');
          
          // Start sync service
          await syncService.setMessCode(code);
          await syncService.markAsSourceDevice();
          await syncService.registerDevice();
          
          setSyncing(true);
          setSyncStatus('Adding data to sync queue...');
          try {
            await syncService.addAllExistingToOutbox();
            setSyncStatus('Uploading...');
            await syncService.manualSync();
            setMessDevices(await syncService.getMessDevices());
            setMsg('Mess created and synced successfully');
          } catch (e: any) {
            setSyncError(e?.message || 'Upload failed. Tap Sync Now to retry.');
            setSyncStatus('Upload failed - tap Sync Now to retry');
          } finally {
            setSyncing(false);
            setTimeout(() => setSyncStatus(''), 5000);
          }
        }}
      ]
    );
  };

  const joinMess = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      Alert.alert('Error', 'Please enter a sync code');
      return;
    }
    
    if (code === messCode) {
      Alert.alert('Error', 'Cannot join your own mess');
      return;
    }
    
    Alert.alert(
      'Join Existing Mess',
      `This will:\n1. Backup your current data\n2. Clear all local data\n3. Download data from mess code: ${code}\n\nYour local data will be replaced. Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Join', style: 'destructive', onPress: async () => {
          setSyncing(true);
          setSyncStatus('Backing up data...');
          let backupPath = '';
          try {
            // Backup current data
            const backup = await dbExportBackup();
            backupPath = `${FileSystem.documentDirectory}backup_before_join_${Date.now()}.json`;
            await FileSystem.writeAsStringAsync(backupPath, JSON.stringify(backup, null, 2));
            
            setSyncStatus('Validating sync code...');
            await syncService.validateMessCode(code);
            
            setSyncStatus('Clearing local data...');
            await syncService.clearSyncedData();
            
            setSyncStatus('Preparing sync...');
            // Set mess code first to enable sync service
            await syncService.setMessCode(code);
            // Then mark as joining device to reset cursors for full download
            await syncService.markAsJoiningDevice();
            await syncService.registerDevice();
            
            setSyncStatus('Downloading data...');
            await syncService.manualSync();
            
            // Save settings only after successful download
            await settingSet('mess_code', code);
            await settingSet('sync_enabled', 'true');
            setMessCode(code);
            setSyncEnabled(true);
            setSyncMode('none');
            setJoinCode('');
            setMessDevices(await syncService.getMessDevices());
            setMsg(`Joined mess ${code} successfully`);
          } catch (e: any) {
            setSyncError(e?.message || 'Failed to join mess');
            setSyncStatus('Download failed - restoring backup...');
            
            // Restore backup on failure
            if (backupPath) {
              try {
                const backupText = await FileSystem.readAsStringAsync(backupPath);
                const backup = JSON.parse(backupText);
                await dbImportBackup(backup);
                setSyncStatus('Backup restored');
              } catch (restoreErr) {
                console.error('Failed to restore backup:', restoreErr);
                setSyncStatus('Backup restore failed');
              }
            }
            
            Alert.alert('Join Failed', e?.message || 'Failed to join mess. Your data has been restored from backup.');
          } finally {
            setSyncing(false);
            setTimeout(() => setSyncStatus(''), 3000);
          }
        }}
      ]
    );
  };

  const manualSync = async () => {
    if (!messCode) {
      Alert.alert('Sync code required', 'Please set a sync code first');
      return;
    }
    
    console.log('Settings: manualSync called, messCode=', messCode);
    setSyncing(true);
    setSyncStatus('Syncing...');
    setSyncError(null);
    
    try {
      await syncService.manualSync();
      console.log('Settings: manualSync completed successfully');
      setMsg('Sync successful');
    } catch (e: any) {
      console.error('Settings: manualSync failed', e);
      setMsg('Sync failed: ' + (e?.message || e));
    } finally {
      // Refresh status on both success and failure
      const status = await syncService.getDetailedStatus();
      const formatLastSync = (dateStr: string | null) => {
        if (!dateStr) return 'Never';
        try {
          return new Date(dateStr).toLocaleString();
        } catch {
          return 'Never';
        }
      };
      setLastSync(formatLastSync(status.lastSyncTime));
      setPendingChanges(status.pendingChanges);
      setSyncError(status.lastError);
      
      setSyncing(false);
      setTimeout(() => setSyncStatus(''), 3000);
      setTimeout(() => setMsg(''), 3000);
    }
  };

  const checkOrphans = async () => {
    const violations = await checkForeignKeys();
    setFkViolations(violations);
    if (violations.length > 0) {
      Alert.alert('Foreign Key Violations', `Found ${violations.length} orphaned records. Check console for details.`);
      console.log('FK Violations:', violations);
    } else {
      Alert.alert('No Violations', 'No foreign key violations found.');
    }
  };

  const clearStuckOps = async () => {
    Alert.alert(
      'Clear Stuck Operations',
      `This will clear ${pendingChanges} pending sync operations. Use this only if sync is stuck due to errors. Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: async () => {
          setSyncing(true);
          setSyncStatus('Clearing stuck operations...');
          try {
            const cleared = await syncService.clearStuckOperations();
            setMsg(`Cleared ${cleared} stuck operations`);
            // Refresh pending changes count
            const status = await syncService.getDetailedStatus();
            setPendingChanges(status.pendingChanges);
          } catch (e: any) {
            setMsg('Failed to clear: ' + (e?.message || e));
          } finally {
            setSyncing(false);
            setTimeout(() => setSyncStatus(''), 3000);
            setTimeout(() => setMsg(''), 3000);
          }
        }},
      ]
    );
  };

  const inspectPendingOps = async () => {
    setSyncing(true);
    setSyncStatus('Inspecting pending operations...');
    try {
      const details = await syncService.inspectPendingOperations();
      console.log('Pending operations details:', details);
      Alert.alert(
        'Pending Operations',
        `Total: ${details.total}\n\nBy Table:\n${Object.entries(details.byTable).map(([table, count]) => `${table}: ${count}`).join('\n')}\n\nCheck console for sample data.`,
        [{ text: 'OK' }]
      );
    } catch (e: any) {
      setMsg('Failed to inspect: ' + (e?.message || e));
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncStatus(''), 3000);
    }
  };

  const repairStuckOps = async () => {
    Alert.alert(
      'Repair Stuck Operations',
      `This will repair ${pendingChanges} pending sync operations by removing obsolete fields (like old 'type' column) while preserving valid business data. Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Repair', style: 'default', onPress: async () => {
          setSyncing(true);
          setSyncStatus('Repairing stuck operations...');
          try {
            const repaired = await syncService.repairStuckOperations();
            setMsg(`Repaired ${repaired} operations`);
            // Refresh pending changes count
            const status = await syncService.getDetailedStatus();
            setPendingChanges(status.pendingChanges);
          } catch (e: any) {
            setMsg('Failed to repair: ' + (e?.message || e));
          } finally {
            setSyncing(false);
            setTimeout(() => setSyncStatus(''), 3000);
            setTimeout(() => setMsg(''), 3000);
          }
        }},
      ]
    );
  };

  const leaveMess = async () => {
    const pending = pendingChanges;
    
    Alert.alert(
      'Leave Mess',
      pending > 0 
        ? `You have ${pending} pending change${pending > 1 ? 's' : ''} that will not be synced. Your data will remain on this device, but sync will be disabled. Continue?`
        : 'This will disable sync for this device. Your data will remain on the device, but will no longer sync with the cloud. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: async () => {
          setSyncing(true);
          setSyncStatus('Stopping sync...');
          try {
            // Stop sync first
            await syncService.leaveMess();
            
            setSyncStatus('Clearing sync data...');
            await settingSet('mess_code', '');
            await settingSet('sync_enabled', 'false');
            setMessCode('');
            setSyncEnabled(false);
            setLastSync('');
            setSyncError(null);
            setPendingChanges(0);
            
            setMsg('Left mess successfully. Data preserved locally.');
          } catch (e: any) {
            setSyncError(e?.message || 'Failed to leave mess');
            Alert.alert('Leave Failed', e?.message || 'Failed to leave mess. Please try again.');
          } finally {
            setSyncing(false);
            setSyncStatus('');
          }
        }}
      ]
    );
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


      <SectionTitle>Data Synchronization</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name={isOnline ? 'wifi' : 'wifi-outline'} size={20} color={isOnline ? colors.primary : colors.muted} />
            <Muted style={{ marginLeft: 8 }}>{isOnline ? 'Online' : 'Offline'}</Muted>
          </View>
          <Muted>{syncEnabled ? 'Sync Active' : 'Sync Inactive'}</Muted>
        </View>
        
        {!syncEnabled ? (
          <>
            <Muted style={{ marginBottom: 12 }}>
              Set up sync to share data between devices:
            </Muted>
            <View style={{ marginBottom: 8 }}>
              <Btn 
                label="Create Mess" 
                icon="add-circle-outline"
                onPress={() => setSyncMode('create')}
              />
            </View>
            <Btn 
              label="Join Mess" 
              icon="log-in-outline"
              onPress={() => setSyncMode('join')}
            />
          </>
        ) : (
          <>
            {messCode && (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                <View style={{ flex: 1, backgroundColor: colors.primaryLight, padding: 12, borderRadius: 10 }}>
                  <Text style={{ fontWeight: '700', fontSize: 16, color: colors.text, letterSpacing: 2 }}>
                    {messCode}
                  </Text>
                </View>
                <TouchableOpacity style={{ marginLeft: 8 }} onPress={copyMessCode}>
                  <Ionicons name="copy-outline" size={24} color={colors.primary} />
                </TouchableOpacity>
              </View>
            )}
            <View style={{ marginBottom: 8 }}>
              <Muted style={{ marginBottom: 2 }}>
                Status: {syncing ? 'Synchronizing...' : isOnline ? (lastSync !== 'Never' ? 'Up to Date' : 'Connected — Not Yet Synchronized') : 'Offline'}
              </Muted>
              <Muted style={{ marginBottom: 2 }}>
                Last successful: {lastSync}
              </Muted>
              {lastAttemptedSync && lastAttemptedSync !== 'Never' && lastAttemptedSync !== lastSync && (
                <Muted style={{ marginBottom: 2 }}>
                  Last attempted: {lastAttemptedSync}
                </Muted>
              )}
              {pendingChanges > 0 && (
                <Muted style={{ color: colors.orange, marginBottom: 2 }}>
                  {pendingChanges} pending change{pendingChanges > 1 ? 's' : ''}
                </Muted>
              )}
              {syncError && (
                <Muted style={{ color: colors.red, marginBottom: 2 }}>
                  Last error: {syncError}
                </Muted>
              )}
              {messDevices.length > 0 && (
                <Muted style={{ marginBottom: 2 }}>
                  Connected devices: {messDevices.filter(d => d.is_online).length} online, {messDevices.length} total
                </Muted>
              )}
            </View>
            <Btn 
              small 
              label={syncing ? 'Syncing...' : 'Sync Now'} 
              icon="refresh-outline" 
              onPress={manualSync}
              disabled={syncing || !isOnline}
            />
            <View style={{ marginTop: 8 }}>
              <Btn 
                small 
                outline 
                label="Leave Mess" 
                icon="log-out-outline"
                onPress={leaveMess}
                disabled={syncing}
              />
            </View>
            <View style={{ marginTop: 8 }}>
              <Btn 
                small 
                outline 
                label="Check FK Violations" 
                icon="alert-circle-outline"
                onPress={checkOrphans}
                disabled={syncing}
              />
            </View>
            <View style={{ marginTop: 8 }}>
              <Btn 
                small 
                outline 
                label="Inspect Pending Operations" 
                icon="search-outline"
                onPress={inspectPendingOps}
                disabled={syncing}
              />
            </View>
            <View style={{ marginTop: 8 }}>
              <Btn 
                small 
                outline 
                label="Repair Stuck Operations" 
                icon="build-outline"
                onPress={repairStuckOps}
                disabled={syncing}
              />
            </View>
            {pendingChanges > 0 && (
              <View style={{ marginTop: 8 }}>
                <Btn 
                  small 
                  outline 
                  label="Clear Stuck Operations" 
                  icon="trash-outline"
                  color={colors.red}
                  onPress={clearStuckOps}
                  disabled={syncing}
                />
              </View>
            )}
            
            {messDevices.length > 0 && (
              <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border }}>
                <Muted style={{ marginBottom: 8, fontWeight: '700' }}>
                  Connected Devices ({messDevices.length})
                </Muted>
                {messDevices.map((device, idx) => (
                  <View key={device.id || idx} style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                    <Muted>{device.device_name || 'Unknown Device'}</Muted>
                    <Muted style={{ fontSize: 12 }}>
                      {device.last_sync_at ? new Date(device.last_sync_at).toLocaleString() : 'Never'}
                    </Muted>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </Card>

      {/* Create Mess Modal */}
      {syncMode === 'create' && (
        <Card style={{ backgroundColor: colors.primaryLight }}>
          <SectionTitle>Create New Mess</SectionTitle>
          <Muted style={{ marginBottom: 12 }}>
            This will upload all your existing data to the cloud. A sync code will be generated automatically. Share it with other devices to let them join.
          </Muted>
          <Btn 
            label="Create & Upload" 
            icon="cloud-upload-outline"
            onPress={createMess}
            disabled={syncing}
          />
          <View style={{ marginTop: 8 }}>
            <Btn 
              small 
              label="Cancel" 
              onPress={() => setSyncMode('none')}
            />
          </View>
        </Card>
      )}

      {/* Join Mess Modal */}
      {syncMode === 'join' && (
        <Card style={{ backgroundColor: colors.primaryLight }}>
          <SectionTitle>Join Existing Mess</SectionTitle>
          <Muted style={{ marginBottom: 8 }}>
            Enter the sync code from another device to download its data.
          </Muted>
          <TextInput
            style={s.input}
            placeholder="Enter sync code (e.g., MABC123)"
            value={joinCode}
            onChangeText={setJoinCode}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <View style={{ marginTop: 8 }}>
            <Btn 
              label="Join & Download" 
              icon="cloud-download-outline"
              onPress={joinMess}
              disabled={syncing || !joinCode.trim()}
            />
          </View>
          <View style={{ marginTop: 8 }}>
            <Btn 
              small 
              label="Cancel" 
              onPress={() => setSyncMode('none')}
            />
          </View>
        </Card>
      )}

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
export function BackupScreen() {
  const { t } = useLang();
  const [busy, setBusy] = useState(false);
  const [lastBackup, setLastBackup] = useState('');
  const [msg, setMsg] = useState('');

  useQuery(async () => { setLastBackup(await settingGet('last_backup_at')); return null; }, []);

  const doBackup = async () => {
    setBusy(true); setMsg('');
    try {
      const backup = await dbExportBackup();
      const json = JSON.stringify(backup, null, 2);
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
      const backup = JSON.parse(text);
      // safety: snapshot current data as a recovery backup before replacing
      const dir = FileSystem.documentDirectory ?? FileSystem.cacheDirectory;
      try {
        const recovery = await dbExportBackup();
        await FileSystem.writeAsStringAsync(
          `${dir}mess-recovery-${Date.now()}.json`, JSON.stringify(recovery, null, 2));
      } catch {}
      Alert.alert('Restore backup?', 'Current data will be replaced by the backup contents.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restore', style: 'destructive', onPress: async () => {
          try {
            await dbImportBackup(backup);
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
