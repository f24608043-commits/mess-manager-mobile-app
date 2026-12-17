import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import { all, get } from '../db';
import * as db from '../db';
import { listItems, listWarehouses, defaultWarehouseId } from '../catalog';
import { colors, money, num, qty as fmtQty, fmtDate } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, ListRow, Empty, Loading, Badge, Picker, Field, Btn, ErrorBox, Chip } from '../components';
import { enqueue, useSync } from '../sync';
import { useAuth } from '../auth';

// ================= Issue stock (manual issue) =================
interface IssueLine { key: string; item_id: string | null; qty: string }

export function IssueStockScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetItem = route?.params?.itemId as string | undefined;
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [purpose, setPurpose] = useState('');
  const [recipient, setRecipient] = useState('');
  const [lines, setLines] = useState<IssueLine[]>([{ key: '1', item_id: presetItem ?? null, qty: '' }]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useQuery<any[]>(() => listItems(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  React.useEffect(() => { if (!warehouseId) defaultWarehouseId().then(id => id && setWarehouseId(id)); }, []);

  const setLine = (key: string, patch: Partial<IssueLine>) =>
    setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l));

  const save = async () => {
    if (!warehouseId) { setErr('Select warehouse'); return; }
    if (!purpose.trim()) { setErr('Enter purpose (e.g. kitchen, event)'); return; }
    const valid = lines.filter(l => l.item_id && num(l.qty) > 0);
    if (!valid.length) { setErr('Add at least one item with quantity'); return; }
    setBusy(true); setErr('');
    try {
      const id = randomUUID();
      const payload = {
        id, warehouse_id: warehouseId, purpose: purpose.trim(),
        recipient: recipient.trim() || undefined,
        items: valid.map(l => ({
          id: randomUUID(), item_id: l.item_id, qty: num(l.qty),
          movement_id: `${id}:mv:${l.item_id}:${randomUUID().slice(0, 8)}`,
        })),
      };
      await db.localIssue({ ...payload, issued_at: new Date().toISOString() });
      await enqueue('issue.create', payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Issue Stock</Title>
      <Muted>Give stock out for kitchen, staff or events</Muted>
      <Card>
        <ErrorBox text={err} />
        <Picker label="From warehouse *" value={warehouseId}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={id => setWarehouseId(id)} placeholder="Choose warehouse" />
        <Field label="Purpose *" value={purpose} onChange={setPurpose} placeholder="e.g. Kitchen — daily cooking" />
        <Field label="Given to (optional)" value={recipient} onChange={setRecipient} placeholder="e.g. Cook Ahmed" />
      </Card>
      <SectionTitle>Items to Issue</SectionTitle>
      <Card>
        {lines.map((l, idx) => {
          const it = (items.data ?? []).find(i => i.id === l.item_id);
          return (
            <View key={l.key} style={{ marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Picker value={l.item_id} placeholder="Choose item…"
                    options={(items.data ?? []).map(i => ({ id: i.id, label: i.name, sub: i.unit_code ?? '' }))}
                    onSelect={id => setLine(l.key, { item_id: id })} />
                </View>
                {lines.length > 1 && (
                  <TouchableOpacity onPress={() => setLines(ls => ls.filter(x => x.key !== l.key))} style={{ marginLeft: 6 }}>
                    <Ionicons name="trash-outline" size={20} color={colors.red} />
                  </TouchableOpacity>
                )}
              </View>
              <Field label={`Quantity ${it?.unit_code ? `(${it.unit_code})` : ''}`} value={l.qty}
                onChange={v => setLine(l.key, { qty: v })} keyboard="decimal-pad" placeholder="0" />
            </View>
          );
        })}
        <Btn small outline label="+ Add item" icon="add" color={colors.primary}
          onPress={() => setLines(ls => [...ls, { key: String(Date.now()), item_id: null, qty: '' }])} />
      </Card>
      <Btn label={busy ? 'Saving…' : 'Issue Stock'} icon="arrow-up-circle" color={colors.blue} onPress={save} disabled={busy} />
    </Screen>
  );
}

// ================= Wastage =================
export function WastageScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetItem = route?.params?.itemId as string | undefined;
  const [itemId, setItemId] = useState<string | null>(presetItem ?? null);
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [qtyN, setQtyN] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useQuery<any[]>(() => listItems(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  React.useEffect(() => { if (!warehouseId) defaultWarehouseId().then(id => id && setWarehouseId(id)); }, []);
  const selItem = (items.data ?? []).find(i => i.id === itemId);

  const save = async () => {
    if (!itemId) { setErr('Choose item'); return; }
    if (!warehouseId) { setErr('Choose warehouse'); return; }
    if (num(qtyN) <= 0) { setErr('Enter quantity wasted'); return; }
    setBusy(true); setErr('');
    try {
      const id = randomUUID();
      const payload = {
        id, item_id: itemId, warehouse_id: warehouseId, qty: num(qtyN),
        reason: reason.trim() || undefined, wastage_date: date.trim() || undefined,
      };
      await db.localWastage(payload);
      await enqueue('wastage.create', payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Record Wastage</Title>
      <Muted>Log food that spoiled or was thrown away</Muted>
      <Card>
        <ErrorBox text={err} />
        <Picker label="Item *" value={itemId}
          options={(items.data ?? []).map(i => ({ id: i.id, label: i.name, sub: `${fmtQty(i.total_qty)} ${i.unit_code ?? ''} in stock` }))}
          onSelect={id => setItemId(id)} placeholder="Choose item" />
        <Picker label="Warehouse *" value={warehouseId}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={id => setWarehouseId(id)} placeholder="Choose warehouse" />
        <Field label={`Quantity wasted ${selItem?.unit_code ? `(${selItem.unit_code})` : ''} *`}
          value={qtyN} onChange={setQtyN} keyboard="decimal-pad" placeholder="0" />
        <Field label="Reason" value={reason} onChange={setReason} placeholder="e.g. Spoiled, expired, dropped" />
        <Field label="Date (YYYY-MM-DD, optional)" value={date} onChange={setDate} />
        <Btn label={busy ? 'Saving…' : 'Save Wastage'} icon="trash" color={colors.orange} onPress={save} disabled={busy} />
      </Card>
    </Screen>
  );
}

// ================= Stock verification (adjustment) =================
export function AdjustmentScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetItem = route?.params?.itemId as string | undefined;
  const [itemId, setItemId] = useState<string | null>(presetItem ?? null);
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [actual, setActual] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useQuery<any[]>(() => listItems(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  React.useEffect(() => { if (!warehouseId) defaultWarehouseId().then(id => id && setWarehouseId(id)); }, []);

  const systemQty = async () => {
    if (!itemId || !warehouseId) return null;
    const b = await db.balanceOf(itemId, warehouseId);
    return b.qty;
  };

  const save = async () => {
    if (!itemId || !warehouseId) { setErr('Choose item and warehouse'); return; }
    if (actual.trim() === '') { setErr('Enter the actual counted quantity'); return; }
    setBusy(true); setErr('');
    try {
      const id = randomUUID();
      const payload = {
        id, item_id: itemId, warehouse_id: warehouseId,
        actual_qty: num(actual), reason: reason.trim() || undefined,
      };
      await db.localAdjustmentRequest(payload);
      await enqueue('adjustment.request', payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Check Stock (Verification)</Title>
      <Muted>Count items physically — a manager will approve the difference</Muted>
      <Card>
        <ErrorBox text={err} />
        <Picker label="Item *" value={itemId}
          options={(items.data ?? []).map(i => ({ id: i.id, label: i.name }))}
          onSelect={id => setItemId(id)} placeholder="Choose item" />
        <Picker label="Warehouse *" value={warehouseId}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={id => setWarehouseId(id)} placeholder="Choose warehouse" />
        {itemId && warehouseId && (
          <SystemQty itemId={itemId} warehouseId={warehouseId} />
        )}
        <Field label="Actual quantity counted *" value={actual} onChange={setActual} keyboard="decimal-pad" placeholder="0" />
        <Field label="Reason / notes" value={reason} onChange={setReason} placeholder="e.g. Monthly stock check" />
        <Btn label={busy ? 'Sending…' : 'Send for Approval'} icon="paper-plane" color={colors.primaryDark} onPress={save} disabled={busy} />
      </Card>
    </Screen>
  );
}

function SystemQty({ itemId, warehouseId }: { itemId: string; warehouseId: string }) {
  const { data } = useQuery(async () => db.balanceOf(itemId, warehouseId), [itemId, warehouseId]);
  if (!data) return null;
  return (
    <View style={{ backgroundColor: colors.blueBg, borderRadius: 10, padding: 10, marginBottom: 12 }}>
      <Muted>System shows: <Text style={{ fontWeight: '800', color: colors.blue }}>{fmtQty(data.qty)}</Text></Muted>
    </View>
  );
}

// ================= Adjustments list (pending approvals) =================
export function AdjustmentsScreen() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [filter, setFilter] = useState('pending');
  const adjs = useQuery<any[]>(() =>
    all(`select a.*, i.name as item_name, u.code as unit_code, w.name as warehouse_name
         from stock_adjustments a
         left join items i on i.id=a.item_id
         left join units u on u.id=i.unit_id
         left join warehouses w on w.id=a.warehouse_id
         where a.status=? order by a.created_at desc limit 200`, [filter]), [filter]);

  const decide = async (a: any, approve: boolean) => {
    await db.localAdjustmentDecide({ id: a.id, approve });
    await enqueue('adjustment.decide', { id: a.id, approve });
  };

  return (
    <Screen>
      <Title>Stock Checks</Title>
      <Muted>Physical verification requests</Muted>
      <View style={{ flexDirection: 'row', marginBottom: 10 }}>
        {['pending', 'approved', 'rejected'].map(f => (
          <Chip key={f} label={f[0].toUpperCase() + f.slice(1)} active={filter === f} onPress={() => setFilter(f)} />
        ))}
      </View>
      {adjs.loading ? <Loading /> : (adjs.data ?? []).map(a => (
        <Card key={a.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{a.item_name ?? a.item_id}</Text>
              <Muted>{a.warehouse_name} · {fmtDate(a.created_at)}</Muted>
            </View>
            <Badge text={a.status.toUpperCase()}
              color={a.status === 'approved' ? '#fff' : a.status === 'rejected' ? '#fff' : colors.orange}
              bg={a.status === 'approved' ? colors.primary : a.status === 'rejected' ? colors.red : colors.orangeBg} />
          </Row>
          <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <Muted>System: {fmtQty(a.system_qty)} → Actual: {fmtQty(a.actual_qty)}</Muted>
            <Text style={{ fontWeight: '800', color: num(a.difference) < 0 ? colors.red : colors.primary }}>
              {num(a.difference) > 0 ? '+' : ''}{fmtQty(a.difference)}
            </Text>
          </Row>
          {a.reason ? <Muted style={{ marginTop: 4 }}>“{a.reason}”</Muted> : null}
          {a.status === 'pending' && isAdmin && (
            <View style={{ flexDirection: 'row', marginTop: 10 }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Btn small label="Approve" icon="checkmark" color={colors.primary} onPress={() => decide(a, true)} />
              </View>
              <View style={{ flex: 1 }}>
                <Btn small outline label="Reject" icon="close" color={colors.red} onPress={() => decide(a, false)} />
              </View>
            </View>
          )}
        </Card>
      ))}
      {!adjs.loading && !(adjs.data ?? []).length && <Empty text="No stock checks" />}
    </Screen>
  );
}

// ================= Transfers =================
export function TransfersScreen() {
  const nav = useNavigation<any>();
  const [showForm, setShowForm] = useState(false);
  const [itemId, setItemId] = useState<string | null>(null);
  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [qtyN, setQtyN] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');

  const items = useQuery<any[]>(() => listItems(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  const transfers = useQuery<any[]>(() =>
    all(`select t.*, i.name as item_name, wf.name as from_name, wt.name as to_name
         from stock_transfers t
         left join items i on i.id=t.item_id
         left join warehouses wf on wf.id=t.from_warehouse_id
         left join warehouses wt on wt.id=t.to_warehouse_id
         order by t.created_at desc limit 200`), []);

  const save = async () => {
    if (!itemId || !fromId || !toId) { setErr('Fill all fields'); return; }
    if (fromId === toId) { setErr('Source and destination must differ'); return; }
    if (num(qtyN) <= 0) { setErr('Enter quantity'); return; }
    const id = randomUUID();
    const payload = { id, item_id: itemId, from_warehouse_id: fromId, to_warehouse_id: toId, qty: num(qtyN), note: note.trim() || undefined };
    await db.localTransferCreate(payload);
    await enqueue('transfer.create', payload);
    setShowForm(false); setErr('');
  };

  const complete = async (t: any) => {
    await db.localTransferComplete({ id: t.id });
    await enqueue('transfer.complete', { id: t.id });
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Transfers</Title>
        <TouchableOpacity style={s.fab} onPress={() => setShowForm(!showForm)}>
          <Ionicons name={showForm ? 'close' : 'add'} size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      {showForm && (
        <Card>
          <ErrorBox text={err} />
          <Picker label="Item *" value={itemId} options={(items.data ?? []).map(i => ({ id: i.id, label: i.name }))}
            onSelect={id => setItemId(id)} placeholder="Choose item" />
          <Picker label="From warehouse *" value={fromId} options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
            onSelect={id => setFromId(id)} placeholder="Source" />
          <Picker label="To warehouse *" value={toId} options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
            onSelect={id => setToId(id)} placeholder="Destination" />
          <Field label="Quantity *" value={qtyN} onChange={setQtyN} keyboard="decimal-pad" />
          <Field label="Note" value={note} onChange={setNote} />
          <Btn label="Send Transfer" icon="swap-horizontal" onPress={save} />
        </Card>
      )}
      {transfers.loading ? <Loading /> : (transfers.data ?? []).map(t => (
        <Card key={t.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{t.item_name ?? t.item_id}</Text>
              <Muted>{t.from_name} → {t.to_name} · {fmtQty(t.qty)} · {fmtDate(t.created_at)}</Muted>
            </View>
            <Badge text={t.status.toUpperCase()}
              color={t.status === 'completed' ? '#fff' : colors.orange}
              bg={t.status === 'completed' ? colors.primary : colors.orangeBg} />
          </Row>
          {t.status !== 'completed' && t.status !== 'cancelled' && (
            <Btn small label="Mark Completed" icon="checkmark-done" color={colors.primary} onPress={() => complete(t)} />
          )}
        </Card>
      ))}
      {!transfers.loading && !(transfers.data ?? []).length && <Empty text="No transfers" />}
    </Screen>
  );
}

// ================= Shopping list =================
export function ShoppingListScreen() {
  const list = useQuery<any[]>(() =>
    all(`select i.*, u.code as unit_code, c.name as category_name
         from items i left join units u on u.id=i.unit_id left join categories c on c.id=i.category_id
         where i.is_active=1`), []);
  const [items, setItems] = useState<any[] | null>(null);

  React.useEffect(() => {
    (async () => {
      const all = await listItems();
      const out: any[] = [];
      for (const i of all) {
        const qtyN = num(i.total_qty ?? 0);
        const min = num(i.min_stock ?? 0);
        if (min > 0 && qtyN <= min) {
          const lastPrice = await get<any>(
            `select unit_price from purchase_items pi join purchases p on p.id=pi.purchase_id
             where pi.item_id=? and p.status != 'cancelled' order by p.purchase_date desc limit 1`, [i.id]);
          const price = num(lastPrice?.unit_price);
          out.push({ ...i, buy_qty: Math.max(min * 2 - qtyN, min), last_price: price });
        }
      }
      setItems(out);
    })();
  }, [list.data]);

  const shown = items ?? [];
  const totalEst = shown.reduce((s, i) => s + num(i.buy_qty) * num(i.last_price), 0);

  return (
    <Screen>
      <Title>Shopping List</Title>
      <Muted>Items below minimum stock — suggested purchase quantities</Muted>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Muted>Estimated total</Muted>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.primaryDark }}>{money(totalEst)}</Text>
        </Row>
      </Card>
      {shown.map(i => (
        <Card key={i.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{i.name}</Text>
              <Muted>Have {fmtQty(i.total_qty)} · min {fmtQty(i.min_stock)} {i.unit_code ?? ''}</Muted>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontWeight: '800', color: colors.primary }}>Buy {fmtQty(i.buy_qty)} {i.unit_code ?? ''}</Text>
              <Muted>≈ {money(num(i.buy_qty) * num(i.last_price))} {i.last_price ? '' : '(no price)'}</Muted>
            </View>
          </Row>
        </Card>
      ))}
      {!shown.length && <Empty text="Nothing to buy — stock is healthy" />}
    </Screen>
  );
}

// ================= Issues list =================
export function IssuesScreen() {
  const nav = useNavigation<any>();
  const issues = useQuery<any[]>(() =>
    all(`select si.*, w.name as warehouse_name,
         (select group_concat(i.name || ' ' || sii.qty || ' ' || coalesce(u.code,''), ', ')
          from stock_issue_items sii join items i on i.id=sii.item_id
          left join units u on u.id=i.unit_id where sii.issue_id=si.id) as items_summary
         from stock_issues si left join warehouses w on w.id=si.warehouse_id
         order by si.created_at desc limit 200`), []);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Stock Issues</Title>
        <TouchableOpacity style={s.fab} onPress={() => nav.navigate('IssueStock')}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      {issues.loading ? <Loading /> : (issues.data ?? []).map(i => (
        <ListRow key={i.id} icon="arrow-up-circle-outline" iconColor={colors.blue}
          title={i.purpose}
          sub={`${i.warehouse_name ?? ''} · ${fmtDate(i.issued_at ?? i.created_at)}${i.recipient ? ` · to ${i.recipient}` : ''}`}
          right={<Muted>{i.items_summary?.slice(0, 40) ?? ''}</Muted>} />
      ))}
      {!issues.loading && !(issues.data ?? []).length && <Empty text="No issues recorded" />}
    </Screen>
  );
}

// ================= Wastage list =================
export function WastageListScreen() {
  const nav = useNavigation<any>();
  const rows = useQuery<any[]>(() =>
    all(`select w.*, i.name as item_name, u.code as unit_code, wname.name as warehouse_name
         from wastage w
         left join items i on i.id=w.item_id
         left join units u on u.id=i.unit_id
         left join warehouses wname on wname.id=w.warehouse_id
         order by w.created_at desc limit 200`), []);
  const total = (rows.data ?? []).reduce((s, r) => s + num(r.value ?? num(r.qty) * num(r.unit_cost)), 0);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Wastage</Title>
        <TouchableOpacity style={s.fab} onPress={() => nav.navigate('Wastage')}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Muted>Total wastage value</Muted>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.red }}>{money(total)}</Text>
        </Row>
      </Card>
      {rows.loading ? <Loading /> : (rows.data ?? []).map(w => (
        <ListRow key={w.id} icon="trash-outline" iconColor={colors.orange}
          title={`${w.item_name ?? 'Item'} — ${fmtQty(w.qty)} ${w.unit_code ?? ''}`}
          sub={`${w.warehouse_name ?? ''} · ${fmtDate(w.wastage_date ?? w.created_at)}${w.reason ? ` · ${w.reason}` : ''}`}
          right={<Text style={{ fontWeight: '700', color: colors.red }}>{money(w.value ?? num(w.qty) * num(w.unit_cost))}</Text>} />
      ))}
      {!rows.loading && !(rows.data ?? []).length && <Empty text="No wastage recorded" />}
    </Screen>
  );
}

const s = StyleSheet.create({
  fab: { width: 42, height: 42, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center' },
});
