import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import { all, get } from '../db';
import * as db from '../db';
import { colors, money, num, fmtDate, fmtDateTime, today, monthKey } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, ListRow, Empty, Loading, Badge, Picker, Field, Btn, ErrorBox, Chip } from '../components';
import { enqueue } from '../sync';
import { api, API_BASE } from '../api';
import { useAuth } from '../auth';
import { useSync } from '../sync';

// ================= Suppliers =================
export function SuppliersScreen() {
  const nav = useNavigation<any>();
  const [showForm, setShowForm] = useState(false);
  const suppliers = useQuery<any[]>(() => all(`select * from suppliers where is_active=1 order by name`), []);
  const balances = useQuery<any>(async () => {
    const rows = await all<any>(`select supplier_id,
        coalesce(sum(case when total is not null then total - amount_paid else 0 end),0) as due
        from purchases group by supplier_id`);
    const pays = await all<any>(`select supplier_id, coalesce(sum(amount),0) as paid from supplier_payments group by supplier_id`);
    return { purchases: rows, payments: pays };
  }, []);

  const dueFor = (id: string) => {
    const p = (balances.data?.purchases ?? []).find((r: any) => r.supplier_id === id);
    const pay = (balances.data?.payments ?? []).find((r: any) => r.supplier_id === id);
    return num(p?.due) ;
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Suppliers</Title>
        <TouchableOpacity style={s.fab} onPress={() => setShowForm(!showForm)}>
          <Ionicons name={showForm ? 'close' : 'add'} size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      {showForm && <SupplierForm onDone={() => setShowForm(false)} />}
      {(suppliers.data ?? []).map(s => {
        const due = dueFor(s.id);
        return (
          <ListRow key={s.id} icon="business-outline" iconColor={colors.primary}
            title={s.name}
            sub={s.phone ?? ''}
            right={
              <View style={{ alignItems: 'flex-end' }}>
                {due > 0 ? <Text style={{ fontWeight: '800', color: colors.red }}>{money(due)}</Text>
                  : <Badge text="CLEAR" color="#fff" bg={colors.primary} />}
                <Muted>due</Muted>
              </View>}
            onPress={() => nav.navigate('SupplierDetail', { id: s.id })} />
        );
      })}
      {!suppliers.loading && !(suppliers.data ?? []).length && <Empty text="No suppliers yet" />}
    </Screen>
  );
}

function SupplierForm({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');

  const save = async () => {
    if (!name.trim()) { setErr('Supplier name is required'); return; }
    const id = randomUUID();
    const payload = { id, name: name.trim(), phone: phone.trim() || undefined, address: address.trim() || undefined, notes: notes.trim() || undefined };
    await db.localSupplierCreate(payload);
    await enqueue('supplier.create', payload);
    onDone();
  };

  return (
    <Card>
      <ErrorBox text={err} />
      <Field label="Supplier name *" value={name} onChange={setName} placeholder="e.g. Metro Foods" />
      <Field label="Phone" value={phone} onChange={setPhone} />
      <Field label="Address" value={address} onChange={setAddress} />
      <Field label="Notes" value={notes} onChange={setNotes} />
      <Btn label="Save Supplier" icon="checkmark" onPress={save} />
    </Card>
  );
}

export function SupplierDetailScreen({ route }: any) {
  const nav = useNavigation<any>();
  const { id } = route.params;
  const supplier = useQuery<any>(async () => {
    const s = await get<any>(`select * from suppliers where id=?`, [id]);
    return s;
  }, [id]);
  const purchases = useQuery<any[]>(() =>
    all(`select * from purchases where supplier_id=? order by purchase_date desc limit 100`, [id]), [id]);
  const payments = useQuery<any[]>(() =>
    all(`select * from supplier_payments where supplier_id=? order by paid_at desc limit 100`, [id]), [id]);
  const priceHist = useQuery<any[]>(() =>
    all(`select pi.item_id, pi.unit_price, pi.qty, p.purchase_date, i.name as item_name
         from purchase_items pi join purchases p on p.id=pi.purchase_id
         join items i on i.id=pi.item_id
         where p.supplier_id=? and p.status != 'cancelled'
         order by p.purchase_date desc limit 50`, [id]), [id]);

  const [showPay, setShowPay] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');

  if (!supplier.data) return <Screen><Loading /></Screen>;
  const s = supplier.data;
  const totalPurchases = (purchases.data ?? []).reduce((a, p) => a + num(p.total), 0);
  const totalPaid = (payments.data ?? []).reduce((a, p) => a + num(p.amount), 0);
  const due = Math.round((totalPurchases - totalPaid) * 100) / 100;

  const recordPayment = async () => {
    if (num(payAmount) <= 0) return;
    const payId = randomUUID();
    const payload = { id: payId, supplier_id: s.id, amount: num(payAmount), method: payMethod, note: 'manual payment' };
    await db.localPayment(payload);
    await enqueue('payment.create', payload);
    setShowPay(false); setPayAmount('');
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
        <TouchableOpacity onPress={() => nav.goBack()} style={{ marginRight: 10 }}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Title size={18}>{s.name}</Title>
      </View>
      <Muted>{s.phone ?? ''} {s.address ? `· ${s.address}` : ''}</Muted>

      <View style={s.statRow}>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.bigStat}>{money(totalPurchases)}</Text><Muted>Total bought</Muted>
        </Card>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[s.bigStat, { color: colors.primary }]}>{money(totalPaid)}</Text><Muted>Paid</Muted>
        </Card>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Text style={[s.bigStat, { color: due > 0 ? colors.red : colors.primary }]}>{money(due)}</Text><Muted>Due</Muted>
        </Card>
      </View>

      {due > 0 && (
        <Btn label="Record Payment" icon="cash-outline" color={colors.orange}
          onPress={() => setShowPay(!showPay)} />
      )}
      {showPay && (
        <Card>
          <Field label="Amount (Rs.)" value={payAmount} onChange={setPayAmount} keyboard="decimal-pad" />
          <Picker label="Method" value={payMethod}
            options={['cash', 'bank_transfer', 'cheque', 'card', 'other'].map(m => ({ id: m, label: m.replace(/_/g, ' ') }))}
            onSelect={id => setPayMethod(id)} />
          <Btn label="Save" icon="checkmark" onPress={recordPayment} />
        </Card>
      )}

      <SectionTitle>Purchases</SectionTitle>
      <Card>
        {(purchases.data ?? []).map(p => (
          <TouchableOpacity key={p.id} onPress={() => nav.navigate('PurchaseDetail', { id: p.id })}
            style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View>
              <Text style={{ fontWeight: '700', color: colors.text }}>{p.invoice_no || 'Purchase'}</Text>
              <Muted>{fmtDate(p.purchase_date ?? p.created_at)}</Muted>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{money(p.total)}</Text>
              <Badge text={p.status?.toUpperCase()} color={p.status === 'paid' ? '#fff' : colors.orange}
                bg={p.status === 'paid' ? colors.primary : colors.orangeBg} />
            </View>
          </TouchableOpacity>
        ))}
        {!(purchases.data ?? []).length && <Muted>No purchases</Muted>}
      </Card>

      <SectionTitle>Price History</SectionTitle>
      <Card>
        {(priceHist.data ?? []).slice(0, 30).map((r, idx) => (
          <Row key={idx} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '600', color: colors.text, fontSize: 13 }}>{r.item_name}</Text>
              <Muted>{fmtDate(r.purchase_date)} · {fmtQtyLocal(r.qty)} qty</Muted>
            </View>
            <Text style={{ fontWeight: '700', color: colors.text }}>{money(r.unit_price)}</Text>
          </Row>
        ))}
        {!(priceHist.data ?? []).length && <Muted>No price history</Muted>}
      </Card>
    </Screen>
  );
}
function fmtQtyLocal(n: any) { const v = num(n); return v % 1 === 0 ? String(v) : v.toFixed(2); }

// ================= Users (admin) =================
export function UsersScreen() {
  const { user: me } = useAuth();
  const users = useQuery<any[]>(() => all(`select id, username, display_name, role, is_active from users order by display_name`), []);
  const [err, setErr] = useState('');
  const [newUser, setNewUser] = useState({ username: '', display_name: '', password: '', role: 'cook' });
  const [showForm, setShowForm] = useState(false);

  const isAdmin = me?.role === 'admin';

  const create = async () => {
    if (!newUser.username.trim() || !newUser.password) { setErr('Username and password are required'); return; }
    try {
      await api.post('/users', { ...newUser, display_name: newUser.display_name.trim() || newUser.username.trim() });
      setShowForm(false); setNewUser({ username: '', display_name: '', password: '', role: 'cook' });
      users.reload();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
  };

  return (
    <Screen>
      <Title>Users</Title>
      <Muted>Mess staff accounts</Muted>
      {isAdmin && (
        <>
          <Btn small label={showForm ? 'Cancel' : '+ Add User'} icon={showForm ? 'close' : 'add'}
            onPress={() => setShowForm(!showForm)} />
          {showForm && (
            <Card>
              <ErrorBox text={err} />
              <Field label="Username *" value={newUser.username} onChange={v => setNewUser(u => ({ ...u, username: v }))} />
              <Field label="Display name" value={newUser.display_name} onChange={v => setNewUser(u => ({ ...u, display_name: v }))} />
              <Field label="Password *" value={newUser.password} onChange={v => setNewUser(u => ({ ...u, password: v }))} secure />
              <Picker label="Role" value={newUser.role}
                options={['admin', 'storekeeper', 'cook', 'accountant', 'auditor'].map(r => ({ id: r, label: r }))}
                onSelect={id => setNewUser(u => ({ ...u, role: id }))} />
              <Btn label="Create User" icon="checkmark" onPress={create} />
            </Card>
          )}
        </>
      )}
      {(users.data ?? []).map(u => (
        <ListRow key={u.id} icon="person-outline"
          title={u.display_name || u.username}
          sub={`@${u.username}`}
          right={<Badge text={u.role?.toUpperCase()} color={colors.primaryDark} bg={colors.primaryLight} />} />
      ))}
    </Screen>
  );
}

// ================= Notifications =================
export function NotificationsScreen() {
  const { user } = useAuth();
  const notifs = useQuery<any[]>(() =>
    all(`select * from notifications where user_id is null or user_id=? order by created_at desc limit 200`, [user?.id ?? '']), [user?.id]);
  const unread = (notifs.data ?? []).filter(n => !n.read).length;

  const markRead = async (n: any) => {
    await db.exec(`update notifications set read=1 where id=?`, [n.id]);
    try { await api.post(`/notifications/${n.id}/read`); } catch {}
    notifs.reload();
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Notifications</Title>
        {unread > 0 && <Badge text={`${unread} new`} color="#fff" bg={colors.red} />}
      </View>
      {(notifs.data ?? []).map(n => (
        <TouchableOpacity key={n.id} onPress={() => markRead(n)} activeOpacity={0.8}>
          <Card style={{ borderLeftWidth: 4, borderLeftColor: n.read ? colors.border : colors.primary }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{n.title}</Text>
              <Muted>{fmtDateTime(n.created_at)}</Muted>
            </Row>
            {n.body ? <Muted style={{ marginTop: 4 }}>{n.body}</Muted> : null}
          </Card>
        </TouchableOpacity>
      ))}
      {!notifs.loading && !(notifs.data ?? []).length && <Empty text="No notifications" />}
    </Screen>
  );
}

// ================= Audit log (admin) =================
export function AuditScreen() {
  const logs = useQuery<any[]>(async () => {
    try {
      const res = await api.get('/audit-logs?limit=200');
      return Array.isArray(res) ? res : (res?.logs ?? res?.data ?? []);
    } catch { return []; }
  }, []);
  const [offline, setOffline] = useState(false);
  React.useEffect(() => { if (logs.data && !logs.data.length) setOffline(true); }, [logs.data]);

  return (
    <Screen>
      <Title>Audit Log</Title>
      <Muted>Who did what and when</Muted>
      {(logs.data ?? []).map((l: any, i: number) => (
        <Card key={l.id ?? i}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{l.action}</Text>
            <Muted>{fmtDateTime(l.created_at)}</Muted>
          </Row>
          <Muted>{l.entity} {l.entity_id ? `· ${String(l.entity_id).slice(0, 8)}…` : ''} {l.user_id ? `· user ${String(l.user_id).slice(0, 8)}…` : ''}</Muted>
        </Card>
      ))}
      {offline && <Empty text="Audit log requires connection to server" />}
      {!logs.loading && !(logs.data ?? []).length && !offline && <Empty text="No audit entries" />}
    </Screen>
  );
}

// ================= Settings =================
export function SettingsScreen() {
  const { org, refreshUser } = useAuth();
  const [name, setName] = useState(org?.name ?? '');
  const [currency, setCurrency] = useState(org?.currency ?? 'PKR');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const sync = useSync();

  const save = async () => {
    setBusy(true); setErr(''); setOk('');
    try {
      await api.put('/settings', { name: name.trim() || undefined, currency: currency.trim() || undefined });
      setOk('Settings saved');
      await refreshUser();
    } catch (e: any) { setErr(e?.message ?? 'Failed — needs connection'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Settings</Title>
      <Muted>Organization details (requires internet)</Muted>
      <Card>
        <ErrorBox text={err} />
        {ok ? <Muted style={{ color: colors.primary, fontWeight: '700' }}>{ok}</Muted> : null}
        <Field label="Mess / organization name" value={name} onChange={setName} />
        <Field label="Currency code" value={currency} onChange={setCurrency} placeholder="PKR" />
        <Btn label={busy ? 'Saving…' : 'Save Settings'} icon="save-outline" onPress={save} disabled={busy || !sync.online} />
        {!sync.online && <Muted>Connect to internet to change settings.</Muted>}
      </Card>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <Text style={{ fontWeight: '700', color: colors.text }}>Server</Text>
            <Muted>API endpoint this app talks to</Muted>
          </View>
        </Row>
        <Muted style={{ marginTop: 6 }}>{API_BASE}</Muted>
      </Card>
    </Screen>
  );
}

// ================= Sync queue viewer =================
export function SyncQueueScreen() {
  const ops = useQuery<any[]>(() => all(`select * from sync_queue order by created_at desc limit 300`), []);
  const pending = (ops.data ?? []).filter(o => o.status === 'pending');
  const failed = (ops.data ?? []).filter(o => o.status === 'failed');

  return (
    <Screen>
      <Title>Sync Queue</Title>
      <Muted>Changes waiting to reach the server</Muted>
      <View style={{ flexDirection: 'row', marginBottom: 10 }}>
        <Badge text={`${pending.length} pending`} color={colors.orange} bg={colors.orangeBg} />
        <View style={{ width: 8 }} />
        <Badge text={`${failed.length} failed`} color="#fff" bg={failed.length ? colors.red : colors.muted} />
      </View>
      {(ops.data ?? []).map(o => (
        <Card key={o.key}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.primaryDark, fontFamily: 'monospace' }}>{o.op}</Text>
            <Badge text={`${o.status} · try ${o.attempts}`}
              color={o.status === 'failed' ? '#fff' : colors.orange}
              bg={o.status === 'failed' ? colors.red : colors.orangeBg} />
          </Row>
          <Muted style={{ marginTop: 4 }}>{fmtDateTime(o.created_at)}</Muted>
          {o.last_error ? <Muted style={{ color: colors.red, marginTop: 4 }}>Error: {o.last_error}</Muted> : null}
        </Card>
      ))}
      {!(ops.data ?? []).length && <Empty text="Queue is empty — everything synced" />}
    </Screen>
  );
}

// ================= More menu =================
const s = StyleSheet.create({
  fab: { width: 42, height: 42, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center' },
  statRow: { flexDirection: 'row', gap: 10 },
  bigStat: { fontSize: 18, fontWeight: '800', color: colors.text },
});
export { s as adminStyles };
