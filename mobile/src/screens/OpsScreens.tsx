import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, TextInput, Alert, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import {
  all, get, exec, listItems, listUnits, listWarehouses, defaultWarehouseId,
  balanceOf, totalQtyOf, receiptCreate, receiptDelete, issueCreate, issueDelete,
  wastageCreate, wastageDelete, adjustmentCreate, transferCreate, notifyDbChange,
} from '../db';
import { useLang } from '../i18n';
import { colors, num, qty as fmtQty, fmtDate, fmtDateTime, today } from '../theme';
import {
  Screen, Card, Row, Muted, Title, SectionTitle, Chip, ListRow, Empty, Loading,
  Badge, Picker, Field, Btn, ErrorBox, Confirm, AppHeader,
} from '../components';
import * as db from '../db';

const RECEIPT_TYPES = ['market', 'donation', 'returned', 'transfer', 'other'];
const PURPOSES = ['general', 'guests', 'events', 'extra_meal', 'staff', 'donation', 'damaged', 'expired', 'wastage', 'other'];

// ======================================================================
// Receipts — incoming stock
// ======================================================================

export function ReceiptListScreen() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const [filter, setFilter] = useState<string>('all');
  const receipts = useQuery<any[]>(() =>
    all(`select r.*,
        (select count(*) from receipt_items ri where ri.receipt_id=r.id) as lines,
        (select coalesce(sum(ri.qty),0) from receipt_items ri where ri.receipt_id=r.id) as total_qty
       from receipts r order by r.received_at desc limit 300`), []);
  let rows = receipts.data ?? [];
  if (filter !== 'all') rows = rows.filter(r => r.receipt_type === filter);

  return (
    <Screen>
      <AppHeader title={t('received')} />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Btn small label={`+ ${t('newReceipt')}`} icon="add" onPress={() => nav.navigate('ReceiptForm')} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label={t('all')} active={filter === 'all'} onPress={() => setFilter('all')} />
        {RECEIPT_TYPES.map(tp => (
          <Chip key={tp} label={tp[0].toUpperCase() + tp.slice(1)} active={filter === tp}
            onPress={() => setFilter(tp)} />
        ))}
      </View>
      {receipts.loading ? <Loading /> : rows.map(r => (
        <ListRow key={r.id}
          title={r.received_from || r.receipt_no || 'Receipt'}
          sub={`${fmtDate(r.received_at)} · ${r.lines} item(s) · ${fmtQty(r.total_qty)} total`}
          icon="download-outline" iconColor={colors.primary}
          right={<Badge text={r.receipt_type ?? 'receipt'} color={colors.primaryDark} bg={colors.primaryLight} />}
          onPress={() => nav.navigate('ReceiptDetail', { id: r.id })} />
      ))}
      {!receipts.loading && !rows.length && <Empty text={t('empty')} />}
    </Screen>
  );
}

export function ReceiptDetailScreen({ route }: any) {
  const nav = useNavigation<any>();
  const { id } = route.params;
  const { t } = useLang();
  const [confirmDel, setConfirmDel] = useState(false);
  const r = useQuery<any>(async () => {
    const rec = await get<any>(`select * from receipts where id=?`, [id]);
    const items = await all<any>(
      `select ri.*, i.name, i.name_ur, u.code as unit_code
       from receipt_items ri join items i on i.id=ri.item_id
       left join units u on u.id=i.unit_id where ri.receipt_id=?`, [id]);
    return rec ? { ...rec, items } : null;
  }, [id]);

  if (!r.data) return <Screen><Loading /></Screen>;
  const rec = r.data;
  return (
    <Screen>
      <AppHeader title={t('newReceipt')} onBack />
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontWeight: '800', fontSize: 17, color: colors.text }}>
              {rec.received_from || 'Receipt'}</Text>
            <Muted>{fmtDateTime(rec.received_at)} · {rec.receipt_type}</Muted>
          </View>
          <Badge text={rec.receipt_type ?? ''} color={colors.primaryDark} bg={colors.primaryLight} />
        </Row>
        {rec.notes ? <Muted style={{ marginTop: 6 }}>{rec.notes}</Muted> : null}
      </Card>
      <Card>
        {rec.items.map((it: any) => (
          <Row key={it.id} style={{ justifyContent: 'space-between', paddingVertical: 6,
            borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{it.name}</Text>
              <Muted>{it.name_ur ?? ''}</Muted>
            </View>
            <Text style={{ fontWeight: '800', color: colors.primary }}>
              +{fmtQty(it.qty)} {it.unit_code ?? ''}</Text>
          </Row>
        ))}
      </Card>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <View style={{ width: '31%', marginRight: '2%' }}>
          <Btn small outline label={t('edit')} icon="create-outline" color={colors.blue}
            onPress={() => nav.navigate('ReceiptForm', { id })} />
        </View>
        <View style={{ width: '31%', marginRight: '2%' }}>
          <Btn small outline label="Duplicate" icon="copy-outline" color={colors.primaryDark}
            onPress={() => nav.navigate('ReceiptForm', { duplicateId: id })} />
        </View>
        <View style={{ width: '31%' }}>
          <Btn small outline label={t('delete')} icon="trash-outline" color={colors.red}
            onPress={() => setConfirmDel(true)} />
        </View>
      </View>
      <Confirm visible={confirmDel} title={`Delete this receipt?`}
        message="Stock quantities will be recalculated."
        confirmLabel={t('delete')} onCancel={() => setConfirmDel(false)}
        onConfirm={async () => { await receiptDelete(id); nav.goBack(); }} />
    </Screen>
  );
}

interface Line { item_id: string | null; qty: string; pack_qty: string }

export function ReceiptFormScreen({ route }: any) {
  const nav = useNavigation<any>();
  const editId = route.params?.id as string | undefined;
  const dupId = route.params?.duplicateId as string | undefined;
  const sourceId = editId ?? dupId;
  const { t } = useLang();
  const [header, setHeader] = useState({
    receipt_no: '', received_from: '', receipt_type: 'market',
    received_at: today(), notes: '',
  });
  const [lines, setLines] = useState<Line[]>([{ item_id: null, qty: '', pack_qty: '' }]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!sourceId);

  const items = useQuery<any[]>(() => listItems(), []);
  const itemMap = new Map((items.data ?? []).map(i => [i.id, i]));

  useQuery(async () => {
    if (!sourceId) return null;
    const rec = await get<any>(`select * from receipts where id=?`, [sourceId]);
    const its = await all<any>(`select * from receipt_items where receipt_id=?`, [sourceId]);
    if (rec) {
      setHeader({
        receipt_no: rec.receipt_no ?? '', received_from: rec.received_from ?? '',
        receipt_type: rec.receipt_type ?? 'market',
        received_at: (rec.received_at ?? '').slice(0, 10) || today(),
        notes: rec.notes ?? '',
      });
      setLines(its.length
        ? its.map((x: any) => ({ item_id: x.item_id, qty: String(x.qty), pack_qty: '' }))
        : [{ item_id: null, qty: '', pack_qty: '' }]);
      setLoaded(true);
    }
    return null;
  }, [sourceId]);

  const setLine = (idx: number, patch: Partial<Line>) =>
    setLines(ls => ls.map((l, i) => i === idx ? { ...l, ...patch } : l));

  const effQty = (l: Line): number => {
    const it = l.item_id ? itemMap.get(l.item_id) : null;
    const factor = Number(it?.pack_factor) || 1;
    const packs = Number(l.pack_qty) || 0;
    const direct = Number(l.qty) || 0;
    return packs > 0 ? packs * factor : direct;
  };

  const save = async () => {
    const valid = lines.filter(l => l.item_id && effQty(l) > 0);
    if (!valid.length) { setErr('Add at least one item with quantity'); return; }
    setBusy(true); setErr('');
    try {
      const payload = {
        receipt_no: header.receipt_no || undefined,
        received_from: header.received_from || undefined,
        receipt_type: header.receipt_type,
        received_at: header.received_at || today(),
        notes: header.notes || undefined,
        items: valid.map(l => ({ item_id: l.item_id!, qty: effQty(l) })),
      };
      if (editId) {
        await receiptDelete(editId);
        await receiptCreate({ ...payload, id: editId });
      } else {
        await receiptCreate(payload);
      }
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed to save'); }
    finally { setBusy(false); }
  };

  if (!loaded) return <Screen><Loading /></Screen>;

  return (
    <Screen>
      <AppHeader title={editId ? t('edit') : dupId ? 'Duplicate Receipt' : t('newReceipt')} onBack />
      <Card>
        <ErrorBox text={err} />
        <Field label={t('receivedFrom')} value={header.received_from} onChange={v => setHeader(h => ({ ...h, received_from: v }))} placeholder="e.g. Grain dealer, donor name" />
        <View style={{ marginBottom: 12 }}>
          <Text style={components.fieldLabelStyle}>{t('receiptType')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {RECEIPT_TYPES.map(tp => (
              <Chip key={tp} label={tp[0].toUpperCase() + tp.slice(1)} active={header.receipt_type === tp}
                onPress={() => setHeader(h => ({ ...h, receipt_type: tp }))} />
            ))}
          </View>
        </View>
        <Field label={t('date')} value={header.received_at} onChange={v => setHeader(h => ({ ...h, received_at: v }))} placeholder="YYYY-MM-DD" />
        <Field label={t('notesLbl')} value={header.notes} onChange={v => setHeader(h => ({ ...h, notes: v }))} multiline />
      </Card>

      <SectionTitle>{t('ingredients')} — {t('quantity')}</SectionTitle>
      {lines.map((l, idx) => {
        const it = l.item_id ? itemMap.get(l.item_id) : null;
        const factor = Number(it?.pack_factor) || 1;
        const showPack = factor > 1 && it?.pack_label;
        return (
          <Card key={idx}>
            <Picker label="Item" value={l.item_id}
              options={(items.data ?? []).map((i: any) => ({
                id: i.id, label: i.name, sub: `${fmtQty(i.total_qty)} ${i.unit_code ?? ''} available`,
              }))}
              onSelect={id => setLine(idx, { item_id: id, pack_qty: '', qty: '' })}
              placeholder="Choose ration item" />
            {it && (
              <Muted>Available: {fmtQty(it.total_qty)} {it.unit_code ?? ''}</Muted>
            )}
            {showPack ? (
              <Field label={`Quantity in ${it.pack_label} (×${fmtQty(factor)} ${it.unit_code})`}
                value={l.pack_qty} onChange={v => setLine(idx, { pack_qty: v })}
                keyboard="decimal-pad" placeholder="e.g. 3" />
            ) : (
              <Field label={`Quantity (${it?.unit_code ?? 'unit'})`}
                value={l.qty} onChange={v => setLine(idx, { qty: v })}
                keyboard="decimal-pad" placeholder="e.g. 50" />
            )}
            <Btn small outline label="Remove" icon="close" color={colors.red}
              onPress={() => setLines(ls => ls.length > 1 ? ls.filter((_, i) => i !== idx) : ls)} />
          </Card>
        );
      })}
      <Btn outline label={`+ ${t('add')}`} icon="add" color={colors.primary}
        onPress={() => setLines(ls => [...ls, { item_id: null, qty: '', pack_qty: '' }])} />
      <Btn label={busy ? 'Saving…' : t('save')} icon="checkmark" onPress={save} disabled={busy} />
    </Screen>
  );
}

// ======================================================================
// Issues — manual stock usage
// ======================================================================

export function IssueFormScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetItem = route.params?.itemId as string | undefined;
  const { t } = useLang();
  const [header, setHeader] = useState({
    issued_at: new Date().toISOString(), purpose: 'general',
    issued_to: '', issued_by: '', note: '',
  });
  const [lines, setLines] = useState<Line[]>([
    { item_id: presetItem ?? null, qty: '', pack_qty: '' },
  ]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useQuery<any[]>(() => listItems(), []);
  const itemMap = new Map((items.data ?? []).map(i => [i.id, i]));

  const setLine = (idx: number, patch: Partial<Line>) =>
    setLines(ls => ls.map((l, i) => i === idx ? { ...l, ...patch } : l));
  const effQty = (l: Line): number => {
    const it = l.item_id ? itemMap.get(l.item_id) : null;
    const factor = Number(it?.pack_factor) || 1;
    const packs = Number(l.pack_qty) || 0;
    return packs > 0 ? packs * factor : (Number(l.qty) || 0);
  };

  const save = async () => {
    const valid = lines.filter(l => l.item_id && effQty(l) > 0);
    if (!valid.length) { setErr('Add at least one item with quantity'); return; }
    // validate stock up-front for a friendly error
    for (const l of valid) {
      const it = itemMap.get(l.item_id!)!;
      const avail = num(it.total_qty);
      if (effQty(l) > avail + 1e-9) {
        setErr(`Not enough ${it.name}: have ${fmtQty(avail)} ${it.unit_code ?? ''}, need ${fmtQty(effQty(l))}`);
        return;
      }
    }
    setBusy(true); setErr('');
    try {
      await issueCreate({
        purpose: header.purpose, issued_to: header.issued_to || undefined,
        issued_by: header.issued_by || undefined, issued_at: header.issued_at,
        note: header.note || undefined,
        items: valid.map(l => ({ item_id: l.item_id!, qty: effQty(l) })),
      });
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed to save'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <AppHeader title={t('newIssue')} onBack />
      <Card>
        <ErrorBox text={err} />
        <View style={{ marginBottom: 12 }}>
          <Text style={components.fieldLabelStyle}>{t('purpose')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {PURPOSES.map(p => (
              <Chip key={p} label={p.replace(/_/g, ' ')} active={header.purpose === p}
                onPress={() => setHeader(h => ({ ...h, purpose: p }))} />
            ))}
          </View>
        </View>
        <Field label={t('issuedTo')} value={header.issued_to} onChange={v => setHeader(h => ({ ...h, issued_to: v }))} placeholder="optional" />
        <Field label="Issued by" value={header.issued_by} onChange={v => setHeader(h => ({ ...h, issued_by: v }))} placeholder="optional" />
        <Field label={t('date')} value={header.issued_at.slice(0, 10)} onChange={v => setHeader(h => ({ ...h, issued_at: `${v}T12:00:00` }))} placeholder="YYYY-MM-DD" />
        <Field label={t('notesLbl')} value={header.note} onChange={v => setHeader(h => ({ ...h, note: v }))} multiline />
      </Card>
      <SectionTitle>{t('quantity')}</SectionTitle>
      {lines.map((l, idx) => {
        const it = l.item_id ? itemMap.get(l.item_id) : null;
        const factor = Number(it?.pack_factor) || 1;
        const showPack = factor > 1 && it?.pack_label;
        return (
          <Card key={idx}>
            <Picker label="Item" value={l.item_id}
              options={(items.data ?? []).map((i: any) => ({
                id: i.id, label: i.name,
                sub: `available ${fmtQty(i.total_qty)} ${i.unit_code ?? ''}`,
              }))}
              onSelect={id => setLine(idx, { item_id: id, pack_qty: '', qty: '' })}
              placeholder="Choose ration item" />
            {it && <Muted>Available: {fmtQty(it.total_qty)} {it.unit_code ?? ''}</Muted>}
            {showPack ? (
              <Field label={`Quantity in ${it.pack_label} (×${fmtQty(factor)} ${it.unit_code})`}
                value={l.pack_qty} onChange={v => setLine(idx, { pack_qty: v })}
                keyboard="decimal-pad" />
            ) : (
              <Field label={`Quantity (${it?.unit_code ?? 'unit'})`}
                value={l.qty} onChange={v => setLine(idx, { qty: v })}
                keyboard="decimal-pad" />
            )}
            <Btn small outline label="Remove" icon="close" color={colors.red}
              onPress={() => setLines(ls => ls.length > 1 ? ls.filter((_, i) => i !== idx) : ls)} />
          </Card>
        );
      })}
      <Btn outline label={`+ ${t('add')}`} icon="add" color={colors.primary}
        onPress={() => setLines(ls => [...ls, { item_id: null, qty: '', pack_qty: '' }])} />
      <Btn label={busy ? 'Saving…' : t('save')} icon="checkmark" onPress={save} disabled={busy} />
    </Screen>
  );
}

export function IssuesScreen() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const issues = useQuery<any[]>(() =>
    all(`select s.*, (select count(*) from stock_issue_items si where si.issue_id=s.id) as lines
         from stock_issues s order by s.issued_at desc limit 300`), []);
  return (
    <Screen>
      <AppHeader title={t('used')} onBack />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Btn small label={`+ ${t('newIssue')}`} icon="add" onPress={() => nav.navigate('IssueForm')} />
      </View>
      {(issues.data ?? []).map(s => (
        <ListRow key={s.id}
          title={s.purpose?.replace(/_/g, ' ') ?? 'Issue'}
          sub={`${fmtDateTime(s.issued_at)} · ${s.lines} item(s)${s.issued_to ? ` · to ${s.issued_to}` : ''}`}
          icon="arrow-up-outline" iconColor={colors.blue}
          right={<Ionicons name="chevron-forward" size={18} color={colors.muted} />}
          onPress={async () => {
            const its = await all<any>(
              `select si.qty, i.name, u.code as unit_code from stock_issue_items si
               join items i on i.id=si.item_id left join units u on u.id=i.unit_id
               where si.issue_id=?`, [s.id]);
            Alert.alert(s.purpose?.replace(/_/g, ' ') ?? 'Issue',
              its.map(x => `${x.name}: ${fmtQty(x.qty)} ${x.unit_code ?? ''}`).join('\n') || 'No items',
              [{ text: 'Close', style: 'cancel' }]);
          }} />
      ))}
      {!(issues.data ?? []).length && !issues.loading && <Empty text={t('empty')} />}
    </Screen>
  );
}

// ======================================================================
// Wastage
// ======================================================================

export function WastageFormScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetItem = route.params?.itemId as string | undefined;
  const { t } = useLang();
  const [itemId, setItemId] = useState<string | null>(presetItem ?? null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(today());
  const [err, setErr] = useState('');
  const items = useQuery<any[]>(() => listItems(), []);
  const itemMap = new Map((items.data ?? []).map(i => [i.id, i]));
  const it = itemId ? itemMap.get(itemId) : null;

  const save = async () => {
    const q = Number(qty);
    if (!itemId || !(q > 0)) { setErr('Choose an item and quantity'); return; }
    const avail = num(it?.total_qty);
    if (q > avail + 1e-9) { setErr(`Not enough stock: have ${fmtQty(avail)}`); return; }
    try {
      await wastageCreate({ item_id: itemId, qty: q, reason: reason || undefined, wastage_date: date });
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
  };

  return (
    <Screen>
      <AppHeader title={t('wastage')} onBack />
      <Card>
        <ErrorBox text={err} />
        <Picker label="Item" value={itemId}
          options={(items.data ?? []).map((i: any) => ({
            id: i.id, label: i.name, sub: `available ${fmtQty(i.total_qty)} ${i.unit_code ?? ''}`,
          }))}
          onSelect={setItemId} placeholder="Choose item" />
        {it && <Muted>Available: {fmtQty(it.total_qty)} {it.unit_code ?? ''}</Muted>}
        <Field label={`Quantity wasted (${it?.unit_code ?? 'unit'})`} value={qty}
          onChange={setQty} keyboard="decimal-pad" />
        <View style={{ marginBottom: 12 }}>
          <Text style={components.fieldLabelStyle}>{t('reason')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {['Spoiled', 'Expired', 'Damaged', 'Dropped', 'Other'].map(r => (
              <Chip key={r} label={r} active={reason === r} onPress={() => setReason(reason === r ? '' : r)} />
            ))}
          </View>
        </View>
        <Field label={t('date')} value={date} onChange={setDate} placeholder="YYYY-MM-DD" />
        <Btn label={t('save')} icon="checkmark" onPress={save} />
      </Card>
    </Screen>
  );
}

export function WastageListScreen() {
  const { t } = useLang();
  const rows = useQuery<any[]>(() =>
    all(`select w.*, i.name as item_name, u.code as unit_code
         from wastage w join items i on i.id=w.item_id
         left join units u on u.id=i.unit_id order by w.wastage_date desc limit 300`), []);
  return (
    <Screen>
      <AppHeader title={t('wastage')} onBack />
      {(rows.data ?? []).map(w => (
        <ListRow key={w.id} title={w.item_name}
          sub={`${fmtDate(w.wastage_date)} · ${w.reason ?? ''}`}
          icon="trash-outline" iconColor={colors.orange}
          right={<Text style={{ fontWeight: '800', color: colors.red }}>−{fmtQty(w.qty)} {w.unit_code ?? ''}</Text>} />
      ))}
      {!(rows.data ?? []).length && !rows.loading && <Empty text={t('empty')} />}
    </Screen>
  );
}

// ======================================================================
// Stock verification (physical count -> adjustment)
// ======================================================================

export function VerifyStockScreen({ route }: any ) {
  const nav = useNavigation<any>();
  const presetItem = route.params?.itemId as string | undefined;
  const { t } = useLang();
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string[]>([]);

  const rows = useQuery<any[]>(() =>
    all(`select i.*, u.code as unit_code,
           (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) as qty
         from items i left join units u on u.id=i.unit_id
         where i.is_active=1 order by i.name`), []);

  const saveAll = async () => {
    setBusy(true); setErr('');
    const applied: string[] = [];
    try {
      for (const i of rows.data ?? []) {
        const raw = counts[i.id];
        if (raw === undefined || raw === '') continue;
        const actual = Number(raw);
        if (!Number.isFinite(actual) || actual < 0) continue;
        const sys = num(i.qty);
        if (Math.abs(actual - sys) < 1e-9) continue;
        await adjustmentCreate({
          item_id: i.id, actual_qty: actual,
          reason: reasons[i.id] || 'Physical stock check',
        });
        applied.push(i.id);
      }
      setDone(applied);
      if (!applied.length) setErr('No differences found — counts match records.');
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <AppHeader title={t('verify')} onBack />
      <Muted>Enter the physical quantity you counted. Differences become adjustments automatically.</Muted>
      <Card>
        <ErrorBox text={err} />
        {(rows.data ?? []).map(i => {
          const sys = num(i.qty);
          const actual = counts[i.id];
          const diff = actual !== undefined && actual !== '' ? Number(actual) - sys : null;
          return (
            <View key={i.id} style={{ marginBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 10 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>{i.name}</Text>
                  <Muted>Recorded: {fmtQty(sys)} {i.unit_code ?? ''}</Muted>
                </View>
                <TextInput
                  style={[s.countInput, diff !== null && Math.abs(diff) > 1e-9 && { borderColor: colors.orange }]}
                  value={actual ?? ''} onChangeText={v => setCounts(c => ({ ...c, [i.id]: v }))}
                  keyboardType="decimal-pad" placeholder={fmtQty(sys)} />
              </Row>
              {diff !== null && Math.abs(diff) > 1e-9 && (
                <Row style={{ marginTop: 6 }}>
                  <Badge text={`diff ${diff > 0 ? '+' : ''}${fmtQty(diff)}`}
                    color={diff > 0 ? colors.primary : colors.red}
                    bg={diff > 0 ? colors.primaryLight : colors.redBg} />
                  <TextInput style={[s.reasonInput, { flex: 1 }]}
                    value={reasons[i.id] ?? ''} onChangeText={v => setReasons(r => ({ ...r, [i.id]: v }))}
                    placeholder="Reason (optional)" />
                </Row>
              )}
            </View>
          );
        })}
        <Btn label={busy ? 'Saving…' : 'Save Adjustments'} icon="checkmark" onPress={saveAll} disabled={busy} />
      </Card>
    </Screen>
  );
}

// ======================================================================
// Transfers between storage locations
// ======================================================================

export function TransfersScreen() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const [itemId, setItemId] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');

  const items = useQuery<any[]>(() => listItems(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  const rows = useQuery<any[]>(() =>
    all(`select t.*, i.name as item_name, u.code as unit_code,
           wf.name as from_name, wt.name as to_name
         from stock_transfers t join items i on i.id=t.item_id
         left join units u on u.id=i.unit_id
         left join warehouses wf on wf.id=t.from_warehouse_id
         left join warehouses wt on wt.id=t.to_warehouse_id
         order by t.created_at desc limit 200`), []);

  const save = async () => {
    const q = Number(qty);
    if (!itemId || !from || !to || !(q > 0)) { setErr('Fill all fields'); return; }
    if (from === to) { setErr('Source and destination must differ'); return; }
    const bal = await balanceOf(itemId, from);
    if (q > bal + 1e-9) { setErr(`Not enough stock at source: ${fmtQty(bal)}`); return; }
    try {
      await transferCreate({ item_id: itemId, from_warehouse_id: from, to_warehouse_id: to, qty: q, note: note || undefined });
      setItemId(null); setQty(''); setNote(''); setErr('');
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
  };

  const itemMap = new Map((items.data ?? []).map(i => [i.id, i]));

  return (
    <Screen>
      <AppHeader title={t('transfer')} onBack />
      <Card>
        <ErrorBox text={err} />
        <Picker label="Item" value={itemId}
          options={(items.data ?? []).map((i: any) => ({ id: i.id, label: i.name }))}
          onSelect={setItemId} placeholder="Choose item" />
        <Picker label="From" value={from}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={setFrom} placeholder="Source" />
        <Picker label="To" value={to}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={setTo} placeholder="Destination" />
        <Field label="Quantity" value={qty} onChange={setQty} keyboard="decimal-pad" />
        <Field label={t('notesLbl')} value={note} onChange={setNote} />
        <Btn label={t('save')} icon="checkmark" onPress={save} />
      </Card>
      <SectionTitle>History</SectionTitle>
      {(rows.data ?? []).map(tr => (
        <ListRow key={tr.id} title={tr.item_name}
          sub={`${tr.from_name} → ${tr.to_name} · ${fmtDate(tr.created_at)}`}
          icon="swap-horizontal-outline" iconColor={colors.primaryDark}
          right={<Text style={{ fontWeight: '800', color: colors.text }}>{fmtQty(tr.qty)} {tr.unit_code ?? ''}</Text>} />
      ))}
      {!(rows.data ?? []).length && <Empty text={t('empty')} />}
    </Screen>
  );
}

// ======================================================================
// Shopping list — items below preferred/minimum stock
// ======================================================================

export function ShoppingListScreen() {
  const { t } = useLang();
  const rows = useQuery<any[]>(() =>
    all(`select i.*, u.code as unit_code,
           (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) as qty
         from items i left join units u on u.id=i.unit_id
         where i.is_active=1 and (
           (i.preferred_stock > 0 and
             (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) < i.preferred_stock)
           or (i.min_stock > 0 and
             (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) <= i.min_stock)
         ) order by i.name`), []);
  const list = rows.data ?? [];
  const text = list.map(i => `• ${i.name}: need ${fmtQty(Math.max(0, num(i.preferred_stock) - num(i.qty)))} ${i.unit_code ?? ''} (have ${fmtQty(i.qty)})`).join('\n');

  return (
    <Screen>
      <AppHeader title={t('shoppingList')} onBack />
      <Card>
        {list.map(i => (
          <Row key={i.id} style={{ justifyContent: 'space-between', paddingVertical: 6,
            borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{i.name}</Text>
              <Muted>Have {fmtQty(i.qty)} {i.unit_code ?? ''} · target {fmtQty(i.preferred_stock || i.min_stock)}</Muted>
            </View>
            <Badge text={`+${fmtQty(Math.max(0, num(i.preferred_stock || i.min_stock) - num(i.qty)))}`}
              color={colors.primary} bg={colors.primaryLight} />
          </Row>
        ))}
        {!list.length && !rows.loading && <Empty text="Stock is at or above targets" />}
      </Card>
      {list.length > 0 && (
        <Btn outline label="Share list" icon="share-outline"
          onPress={() => Share.share({ message: text })} />
      )}
    </Screen>
  );
}

// expose label helper used above
const components = { fieldLabelStyle: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 5 } as any };
const s = StyleSheet.create({
  countInput: { borderWidth: 1, borderColor: colors.border, borderRadius: 10,
    paddingHorizontal: 10, paddingVertical: 8, width: 90, fontSize: 15,
    backgroundColor: colors.card, color: colors.text, textAlign: 'center' },
  reasonInput: { borderWidth: 1, borderColor: colors.border, borderRadius: 10,
    paddingHorizontal: 10, paddingVertical: 8, fontSize: 13, marginLeft: 8,
    backgroundColor: colors.card, color: colors.text },
});
