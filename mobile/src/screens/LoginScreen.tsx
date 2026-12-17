import React, { useState } from 'react';
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../auth';
import { colors } from '../theme';
import { Btn, Field, ErrorBox, Muted } from '../components';
import { API_BASE } from '../api';

export default function LoginScreen() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const submit = async () => {
    if (!username.trim() || !password) { setErr('Enter username and password'); return; }
    setBusy(true); setErr('');
    try {
      await login(username.trim(), password);
    } catch (e: any) {
      setErr(e?.message === 'Cannot reach server — check connection'
        ? `Cannot reach server at ${API_BASE}\n(For Android emulator use 10.0.2.2 — see README)`
        : e?.message ?? 'Login failed');
    } finally { setBusy(false); }
  };

  return (
    <KeyboardAvoidingView style={s.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.header}>
        <View style={s.logo}>
          <Ionicons name="restaurant" size={44} color="#fff" />
        </View>
        <Text style={s.appName}>Mess Manager</Text>
        <Muted style={{ color: 'rgba(255,255,255,0.75)' }}>Mess food stock & meal management</Muted>
      </View>
      <View style={s.form}>
        <ErrorBox text={err} />
        <Field label="Username" value={username} onChange={setUsername} placeholder="e.g. admin" />
        <Field label="Password" value={password} onChange={setPassword} placeholder="••••••••" secure />
        <Btn label={busy ? 'Signing in…' : 'Sign In'} icon="log-in-outline" onPress={submit} disabled={busy} />
        <View style={{ marginTop: 14, backgroundColor: colors.primaryLight, borderRadius: 10, padding: 12 }}>
          <Muted style={{ fontWeight: '700', color: colors.primaryDark }}>Demo accounts</Muted>
          <Muted>admin / admin123 · storekeeper / store123</Muted>
          <Muted>cook / cook123 · accountant / acc123</Muted>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: colors.primaryDark },
  header: { alignItems: 'center', paddingTop: 90, paddingBottom: 30 },
  logo: { width: 84, height: 84, borderRadius: 24, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  appName: { fontSize: 28, fontWeight: '800', color: '#fff' },
  form: { flex: 1, backgroundColor: colors.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 24, paddingTop: 28 },
});
