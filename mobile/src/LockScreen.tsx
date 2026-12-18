import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Crypto from 'expo-crypto';
import { settingGet } from './db';
import { useLang } from './i18n';
import { colors } from './theme';

/** Full-screen PIN gate shown at startup when a PIN is configured. */
export default function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const { t } = useLang();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [hash, setHash] = useState<string | null>(null);

  useEffect(() => {
    settingGet('pin_hash').then(h => setHash(h || null));
  }, []);

  const tryPin = async (value: string) => {
    if (!hash) { onUnlock(); return; }
    const h = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `mm:${value}`);
    if (h === hash) onUnlock();
    else { setErr(t('wrongPin')); setPin(''); }
  };

  return (
    <View style={s.wrap}>
      <Ionicons name="lock-closed" size={56} color="#fff" />
      <Text style={s.title}>{t('enterPin')}</Text>
      <TextInput
        style={s.input}
        value={pin}
        onChangeText={v => {
          const clean = v.replace(/\D/g, '');
          setPin(clean); setErr('');
          if (clean.length >= 4) void tryPin(clean);
        }}
        keyboardType="number-pad" secureTextEntry maxLength={8}
        placeholder="••••" placeholderTextColor="rgba(255,255,255,0.5)" />
      {err ? <Text style={s.err}>{err}</Text> : null}
      <TouchableOpacity style={s.btn} onPress={() => tryPin(pin)}>
        <Text style={s.btnText}>{t('unlock')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center', padding: 30 },
  title: { color: '#fff', fontSize: 20, fontWeight: '800', marginTop: 14, marginBottom: 18 },
  input: { backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, paddingHorizontal: 18,
    paddingVertical: 14, fontSize: 22, color: '#fff', textAlign: 'center', letterSpacing: 6,
    width: 200, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  err: { color: '#FFB4B4', marginTop: 10, fontWeight: '600' },
  btn: { marginTop: 18, backgroundColor: colors.primary, paddingVertical: 13, paddingHorizontal: 34,
    borderRadius: 12 },
  btnText: { color: '#fff', fontWeight: '800', fontSize: 16 },
});
