import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import {
  listItems, listCategories, listUnits, listWarehouses, defaultWarehouseId,
  itemMovements, exec, get, all, insertMovement, recomputeBalance,
} from '../db';
import { useLang } from '../i18n';
import { colors, num, qty as fmtQty, fmtDate, today } from '../theme';
import {
  Screen, Card, Row, Muted, Title, SectionTitle, Chip, ListRow, Empty, Loading,
  Badge, Picker, Field, Btn, ErrorBox, Confirm, AppHeader,
} from '../components';
import * as db from '../db';

const STATUS_COLOR = { ok: colors.primary, low: colors.orange, out: colors.red };

function statusOf(qty: number, min: number): 'ok' | 'low' | 'out' {
  if (qty <= 0) return 'out';
  if (min > 0 && qty <= min) return 'low';
  return 'ok';
}

// ================= Stock list =================
export function StockListScreen() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sort, setSort] = useState<'name' | 'qty'>('name');
  const cats = useQuery<any[]>(() => listCategories('item'), []);
  const items = useQuery<any[]>(() => listItems(q || undefined, cat ?? undefined), [q, cat]);

  let rows = items.data ?? [];
  if (status) rows = rows.filter(i => statusOf(num(i.total_qty), num(i.min_stock)) === status);
  rows = [...rows].sort((a, b) => sort === 'qty'
    ? num(a.total_qty) - num(b.total_qty)
    : String(a.name).localeCompare(String(b.name)));

  return (
    <Screen>
      <AppHeader title={t('stock')} />
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        <View style={s.search}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput style={{ flex: 1, marginLeft: 8, fontSize: 15, color: colors.text }}
            placeholder={t('search')} placeholderTextColor={colors.muted}
            value={q} onChangeText={setQ} />
        </View>
        <TouchableOpacity style={s.addBtn} onPress={() => nav.navigate('ItemForm')}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label={t('all')} active={!cat} onPress={() => setCat(null)} />
        {(cats.data ?? []).map((c: any) => (
          <Chip key={c.id} label={c.name} active={cat === c.id}
            onPress={() => setCat(cat === c.id ? null : c.id)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 }}>
        {([['ok', t('available')], ['low', t('lowStock')], ['out', t('outOfStock')]] as const).map(([k, l]) => (
          <Chip key={k} label={l} active={status === k}
            color={STATUS_COLOR[k]} onPress={() => setStatus(status === k ? null : k)} />
        ))}
        <Chip label={sort === 'name' ? 'A→Z' : t('quantity')} active
          onPress={() => setSort(sort === 'name' ? 'qty' : 'name')} />
      </View>
      {items.loading ? <Loading /> : rows.map(i => {
        const st = statusOf(num(i.total_qty), num(i.min_stock));
        return (
          <ListRow key={i.id}
            title={i.name}
            sub={`${i.name_ur ? i.name_ur + ' · ' : ''}${i.category_name ?? '—'} · ${fmtQty(i.total_qty ?? 0)} ${i.unit_code ?? ''}`}
            icon="cube-outline"
            iconColor={STATUS_COLOR[st]}
            right={st !== 'ok'
              ? <Badge text={st === 'out' ? t('outOfStock') : t('lowStock')}
                  color={st === 'out' ? '#fff' : colors.orange}
                  bg={st === 'out' ? colors.red : colors.orangeBg} />
              : <Text style={{ fontWeight: '700', color: colors.text }}>
                  {fmtQty(i.total_qty ?? 0)} {i.unit_code ?? ''}</Text>}
            onPress={() => nav.navigate('ItemDetail', { id: i.id })} />
        );
      })}
      {!items.loading && !rows.length && <Empty text={t('empty')} />}
    </Screen>
  );
}

// ================= Add / edit item =================
export function ItemFormScreen() {
  const nav = useNavigation<any>();
  const route = useRoute<any>();
  const editId = route.params?.id as string | undefined;
  const { t } = useLang();
  const [f, setF] = useState({
    name: '', name_ur: '', category_id: null as string | null, unit_id: null as string | null,
    min_stock: '', preferred_stock: '', opening_qty: '', storage_location: '',
    expiry_date: '', notes: '', pack_factor: '1', pack_label: '',
  });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(!editId);

  const cats = useQuery<any[]>(() => listCategories('item'), []);
  const units = useQuery<any[]>(() => listUnits(), []);

  useQuery(async () => {
    if (!editId) return null;
    const i = await get<any>(`select * from items where id=?`, [editId]);
    if (i) {
      setF({
        name: i.name ?? '', name_ur: i.name_ur ?? '', category_id: i.category_id,
        unit_id: i.unit_id, min_stock: String(i.min_stock ?? ''),
        preferred_stock: String(i.preferred_stock ?? ''), opening_qty: '',
        storage_location: i.storage_location ?? '', expiry_date: i.expiry_date ?? '',
        notes: i.notes ?? '', pack_factor: String(i.pack_factor ?? 1),
        pack_label: i.pack_label ?? '',
      });
      setLoaded(true);
    }
    return null;
  }, [editId]);

  const set = (k: keyof typeof f) => (v: string) => setF(p => ({ ...p, [k]: v }));

  const save = async () => {
    if (!f.name.trim()) { setErr('Item name is required'); return; }
    setBusy(true); setErr('');
    try {
      const wh = await defaultWarehouseId();
      const opening = Number(f.opening_qty) || 0;
      if (editId) {
        await db.exec(
          `update items set name=?, name_ur=?, category_id=?, unit_id=?, min_stock=?,
             preferred_stock=?, storage_location=?, expiry_date=?, notes=?,
             pack_factor=?, pack_label=? where id=?`,
          [f.name.trim(), f.name_ur || null, f.category_id, f.unit_id,
           Number(f.min_stock) || 0, Number(f.preferred_stock) || 0,
           f.storage_location || null, f.expiry_date || null, f.notes || null,
           Number(f.pack_factor) || 1, f.pack_label || null, editId]);
      } else {
        const id = randomUUID();
        await db.exec(
          `insert into items(id,name,name_ur,category_id,unit_id,min_stock,preferred_stock,
             storage_location,expiry_date,notes,pack_factor,pack_label,is_active,created_at)
           values(?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,
          [id, f.name.trim(), f.name_ur || null, f.category_id, f.unit_id,
           Number(f.min_stock) || 0, Number(f.preferred_stock) || 0,
           f.storage_location || null, f.expiry_date || null, f.notes || null,
           Number(f.pack_factor) || 1, f.pack_label || null, new Date().toISOString()]);
        if (opening > 0) {
          await insertMovement({
            item_id: id, warehouse_id: wh, type: 'opening', qty: opening,
            note: 'Opening stock', occurred_at: today(),
          });
        }
      }
      db.notifyDbChange();
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed to save'); }
    finally { setBusy(false); }
  };

  const archive = () => {
    if (!editId) return;
    Alert.alert('Archive item', 'Hide this item from lists? Its history is kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Archive', style: 'destructive', onPress: async () => {
        await db.exec(`update items set is_active=0 where id=?`, [editId]);
        db.notifyDbChange(); nav.goBack();
      }},
    ]);
  };

  if (!loaded) return <Screen><Loading /></Screen>;

  return (
    <Screen>
      <AppHeader title={editId ? t('editItem') : t('addItem')} onBack />
      <Card>
        <ErrorBox text={err} />
        <Field label={`${t('name')} (English) *`} value={f.name} onChange={set('name')} placeholder="e.g. Basmati Rice" />
        <Field label={`${t('name')} (اردو)`} value={f.name_ur} onChange={set('name_ur')} placeholder="مثلاً چاول" />
        <Picker label={t('category')} value={f.category_id}
          options={(cats.data ?? []).map((c: any) => ({ id: c.id, label: c.name }))}
          onSelect={id => setF(p => ({ ...p, category_id: id }))} placeholder="Choose" />
        <Picker label={t('unit')} value={f.unit_id}
          options={(units.data ?? []).map((u: any) => ({ id: u.id, label: `${u.name} (${u.code})` }))}
          onSelect={id => setF(p => ({ ...p, unit_id: id }))} placeholder="Choose" />
        {!editId && (
          <Field label="Opening quantity" value={f.opening_qty} onChange={set('opening_qty')}
            keyboard="decimal-pad" placeholder="e.g. 100" />
        )}
        <Field label="Minimum stock level" value={f.min_stock} onChange={set('min_stock')}
          keyboard="decimal-pad" placeholder="Alert when below this" />
        <Field label="Preferred stock level" value={f.preferred_stock} onChange={set('preferred_stock')}
          keyboard="decimal-pad" placeholder="e.g. 200" />
        <Field label="Storage location" value={f.storage_location} onChange={set('storage_location')}
          placeholder="e.g. Store room A" />
        <Field label="Expiry date (YYYY-MM-DD)" value={f.expiry_date} onChange={set('expiry_date')} placeholder="optional" />
        <Field label="Pack size (e.g. 1 bag = 50)" value={f.pack_factor} onChange={set('pack_factor')}
          keyboard="decimal-pad" placeholder="1" />
        <Field label="Pack label (e.g. bag)" value={f.pack_label} onChange={set('pack_label')} placeholder="optional" />
        <Field label={t('notesLbl')} value={f.notes} onChange={set('notes')} multiline placeholder="optional" />
        <Btn label={busy ? 'Saving…' : t('save')} icon="checkmark" onPress={save} disabled={busy} />
        {editId && <Btn outline label={t('delete')} icon="archive-outline" color={colors.orange} onPress={archive} />}
      </Card>
    </Screen>
  );
}

// ================= Item detail =================
export function ItemDetailScreen({ route }: any) {
  const nav = useNavigation<any>();
  const { id } = route.params;
  const { t } = useLang();
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [showEditStock, setShowEditStock] = useState(false);
  const [editQty, setEditQty] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editErr, setEditErr] = useState('');

  const item = useQuery<any>(async () => {
    return get<any>(
      `select i.*, c.name as category_name, u.code as unit_code, u.name as unit_name
       from items i left join categories c on c.id=i.category_id
       left join units u on u.id=i.unit_id where i.id=?`, [id]);
  }, [id]);
  const balances = useQuery<any[]>(() =>
    all(`select sb.*, w.name as warehouse_name from stock_balances sb
         join warehouses w on w.id=sb.warehouse_id where sb.item_id=?`, [id]), [id]);
  const movements = useQuery<any[]>(() => itemMovements(id, 100), [id]);
  const recipes = useQuery<any[]>(() =>
    all(`select r.*, ri.qty as ing_qty from recipes r
         join recipe_ingredients ri on ri.recipe_id=r.id
         where ri.item_id=? and r.is_active=1 group by r.id`, [id]), [id]);
  const notes = useQuery<any[]>(() =>
    all(`select * from notes where item_id=? order by created_at desc limit 10`, [id]), [id]);

  if (!item.data) return <Screen><Loading /></Screen>;
  const i = item.data;
  const totalQty = (balances.data ?? []).reduce((s2, b) => s2 + num(b.qty), 0);
  const received = (movements.data ?? []).filter(m => num(m.qty) > 0 && m.type !== 'adjustment')
    .reduce((s2, m) => s2 + num(m.qty), 0);
  const consumed = (movements.data ?? []).filter(m => num(m.qty) < 0)
    .reduce((s2, m) => s2 + Math.abs(num(m.qty)), 0);
  const returned = (movements.data ?? []).filter(m => m.type === 'meal_return' || m.type === 'return')
    .reduce((s2, m) => s2 + num(m.qty), 0);
  const wasted = (movements.data ?? []).filter(m => m.type === 'wastage')
    .reduce((s2, m) => s2 + Math.abs(num(m.qty)), 0);
  const st = statusOf(totalQty, num(i.min_stock));

  const delMovement = async (mvId: string, refType: string, refId: string) => {
    setConfirmDel(null);
    if (refType === 'receipt') await db.receiptDelete(refId);
    else if (refType === 'issue') await db.issueDelete(refId);
    else if (refType === 'wastage') await db.wastageDelete(refId);
    else if (refType === 'adjustment') {
      await db.exec(`delete from stock_adjustments where id=?`, [refId]);
      await db.exec(`delete from stock_movements where ref_type='adjustment' and ref_id=?`, [refId]);
      const wh = (await db.all<any>(`select warehouse_id from stock_movements where item_id=? limit 1`, [id]))[0]?.warehouse_id
        ?? await defaultWarehouseId();
      await db.recomputeBalance(id, wh);
      db.notifyDbChange();
    } else {
      await db.exec(`delete from stock_movements where id=?`, [mvId]);
      const wh = await defaultWarehouseId();
      await db.recomputeBalance(id, wh);
      db.notifyDbChange();
    }
  };

  const saveStockEdit = async () => {
    const newQty = Number(editQty);
    if (isNaN(newQty) || newQty < 0) { setEditErr('Invalid quantity'); return; }
    if (newQty === totalQty) { setShowEditStock(false); return; }
    
    setEditErr('');
    const wh = await defaultWarehouseId();
    const diff = newQty - totalQty;
    
    try {
      const adjId = randomUUID();
      await db.exec(
        `insert into stock_adjustments(id, item_id, warehouse_id, system_qty, actual_qty, difference, reason, created_at)
         values(?,?,?,?,?,?,?,?)`,
        [adjId, id, wh, totalQty, newQty, diff, editReason || 'Manual stock correction', new Date().toISOString()]
      );
      await insertMovement({
        item_id: id, warehouse_id: wh, type: diff > 0 ? 'adjustment_in' : 'adjustment_out',
        qty: Math.abs(diff), ref_type: 'adjustment', ref_id: adjId,
        note: editReason || 'Manual stock correction', occurred_at: today(),
      });
      await db.recomputeBalance(id, wh);
      db.notifyDbChange();
      setShowEditStock(false);
      setEditQty('');
      setEditReason('');
    } catch (e: any) { setEditErr(e?.message ?? 'Failed to update stock'); }
  };

  return (
    <Screen>
      <AppHeader title={i.name} sub={i.name_ur ?? undefined} onBack />
      <Card style={{ alignItems: 'center', paddingVertical: 16 }}>
        <TouchableOpacity onPress={() => { setEditQty(String(totalQty)); setShowEditStock(true); }}>
          <Text style={{ fontSize: 38, fontWeight: '800', color: STATUS_COLOR[st] }}>
            {fmtQty(totalQty)}
          </Text>
        </TouchableOpacity>
        <Muted>{i.unit_name ?? i.unit_code ?? ''} {t('available').toLowerCase()} (tap to edit)</Muted>
        <View style={{ flexDirection: 'row', marginTop: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Badge text={st === 'out' ? t('outOfStock') : st === 'low' ? t('lowStock') : t('available')}
            color={st === 'out' ? '#fff' : st === 'low' ? colors.orange : '#fff'}
            bg={STATUS_COLOR[st]} />
          {i.storage_location ? <Badge text={i.storage_location} color={colors.text} bg={colors.primaryLight} /> : null}
          {i.expiry_date ? <Badge text={`Exp ${fmtDate(i.expiry_date)}`} color={colors.red} bg={colors.redBg} /> : null}
        </View>
      </Card>

      <View style={s.statGrid}>
        {([['Opening/Received', received], ['Consumed', consumed], ['Returned', returned], ['Wasted', wasted]] as const).map(([l, v]) => (
          <Card key={l} style={{ flexBasis: '48%', alignItems: 'center', paddingVertical: 10 }}>
            <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{fmtQty(v)}</Text>
            <Muted style={{ fontSize: 11 }}>{l}</Muted>
          </Card>
        ))}
      </View>

      <Muted>Min: {fmtQty(i.min_stock)} · Preferred: {fmtQty(i.preferred_stock)}
        {i.pack_factor > 1 ? ` · 1 ${i.pack_label || 'pack'} = ${fmtQty(i.pack_factor)}` : ''}
        {i.notes ? ` · ${i.notes}` : ''}</Muted>

      <SectionTitle>{t('quickActions')}</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {([
          ['ReceiptForm', 'download-outline', t('receive'), colors.primary],
          ['IssueForm', 'arrow-up-outline', t('issue'), colors.blue],
          ['WastageForm', 'trash-outline', t('wastage'), colors.orange],
          ['VerifyStock', 'checkbox-outline', t('verify'), colors.primaryDark],
          ['ItemForm', 'create-outline', t('edit'), colors.muted],
        ] as const).map(([screen, icon, label, color]) => (
          <View key={screen} style={{ width: '31%', marginRight: '2%', marginBottom: 8 }}>
            <Btn small outline label={label} icon={icon} color={color}
              onPress={() => nav.navigate(screen, screen === 'ItemForm' ? { id } : { itemId: id })} />
          </View>
        ))}
      </View>

      {(recipes.data ?? []).length > 0 && (
        <>
          <SectionTitle>{t('ingredients')} — {t('menuBuilder')}</SectionTitle>
          <Card>
            {(recipes.data ?? []).map((r: any) => (
              <Row key={r.id} style={{ justifyContent: 'space-between', paddingVertical: 5 }}>
                <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{r.name}</Text>
                <Muted>{fmtQty(r.ing_qty)}</Muted>
              </Row>
            ))}
          </Card>
        </>
      )}

      {(notes.data ?? []).length > 0 && (
        <>
          <SectionTitle>{t('notesLbl')}</SectionTitle>
          <Card>
            {(notes.data ?? []).map((n: any) => (
              <Row key={n.id} style={{ paddingVertical: 5 }}>
                <Ionicons name={n.pinned ? 'pin' : 'document-text-outline'} size={16}
                  color={n.pinned ? colors.orange : colors.muted} style={{ marginRight: 8 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>{n.title}</Text>
                  {n.body ? <Muted numberOfLines={1}>{n.body}</Muted> : null}
                </View>
              </Row>
            ))}
          </Card>
        </>
      )}

      <SectionTitle>{t('recentActivity')}</SectionTitle>
      <Card>
        {(movements.data ?? []).length ? (movements.data ?? []).map(m => {
          const delta = num(m.qty);
          const inbound = delta > 0;
          return (
            <Row key={m.id} style={{ justifyContent: 'space-between', paddingVertical: 7,
              borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', fontSize: 13, color: colors.text }}>
                  {m.type.replace(/_/g, ' ')}
                </Text>
                <Muted>{fmtDate(m.occurred_at)}{m.note ? ` · ${m.note}` : ''}{m.warehouse_name ? ` · ${m.warehouse_name}` : ''}</Muted>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontWeight: '800', marginRight: 8, color: inbound ? colors.primary : colors.red }}>
                  {inbound ? '+' : '−'}{fmtQty(Math.abs(delta))} {i.unit_code ?? ''}
                </Text>
                {['receipt', 'issue', 'wastage', 'adjustment'].includes(m.ref_type) && (
                  <TouchableOpacity onPress={() => setConfirmDel(m.id)}>
                    <Ionicons name="trash-outline" size={17} color={colors.red} />
                  </TouchableOpacity>
                )}
              </View>
            </Row>
          );
        }) : <Empty text={t('empty')} />}
      </Card>

      <Confirm visible={!!confirmDel}
        title="Delete this transaction?"
        message="Stock will be recalculated. This cannot be undone."
        confirmLabel={t('delete')}
        onCancel={() => setConfirmDel(null)}
        onConfirm={() => {
          const m = (movements.data ?? []).find(x => x.id === confirmDel);
          if (m) void delMovement(m.id, m.ref_type, m.ref_id);
        }} />

      <Modal visible={showEditStock} transparent animationType="slide">
        <View style={s.modalBg}>
          <View style={s.sheet}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Title size={17}>Edit Stock Quantity</Title>
              <TouchableOpacity onPress={() => setShowEditStock(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ErrorBox text={editErr} />
            <View style={{ marginBottom: 16 }}>
              <Text style={components.fieldLabelStyle}>Current: {fmtQty(totalQty)} {i.unit_code ?? ''}</Text>
              <Field label="New quantity" value={editQty} onChange={setEditQty}
                keyboard="decimal-pad" placeholder="Enter new quantity" />
            </View>
            <Field label="Reason for change" value={editReason} onChange={setEditReason}
              placeholder="e.g. Correction, Counting error, Damaged goods" multiline />
            <View style={{ flexDirection: 'row', marginTop: 16 }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Btn label="Save" icon="checkmark" onPress={saveStockEdit} />
              </View>
              <View style={{ flex: 1 }}>
                <Btn outline label="Cancel" onPress={() => setShowEditStock(false)} />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const s = StyleSheet.create({
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card,
    borderRadius: 12, paddingHorizontal: 12, height: 46, borderWidth: 1, borderColor: colors.border },
  addBtn: { width: 46, height: 46, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 10 },
  miniBtn: { width: 32, height: 32, borderRadius: 6, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center' },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 20, paddingBottom: 30 },
});
