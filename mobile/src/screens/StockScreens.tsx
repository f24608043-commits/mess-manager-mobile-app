import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '../hooks';
import { listItems, listCategories, listUnits, listWarehouses, itemBalances, itemMovements } from '../catalog';
import { all, get } from '../db';
import { colors, money, num, qty as fmtQty, fmtDate } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, Chip, ListRow, Empty, Loading, Badge, Picker, Field, Btn, ErrorBox } from '../components';
import { enqueue } from '../sync';
import { randomUUID } from 'expo-crypto';
import * as db from '../db';

// ================= Stock list =================
export function StockListScreen() {
  const nav = useNavigation<any>();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string | null>(null);
  const cats = useQuery<any[]>(() => listCategories('item'), []);
  const items = useQuery<any[]>(() => listItems({ q: q || undefined, category_id: cat ?? undefined }), [q, cat]);

  const statusOf = (i: any) => {
    const qtyN = num(i.total_qty ?? i.qty ?? 0);
    const min = num(i.min_stock ?? 0);
    if (qtyN <= 0) return 'out';
    if (min > 0 && qtyN <= min) return 'low';
    return 'ok';
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10 }}>
        <View style={s.search}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput style={{ flex: 1, marginLeft: 8, fontSize: 15, color: colors.text }}
            placeholder="Search items…" placeholderTextColor={colors.muted}
            value={q} onChangeText={setQ} />
        </View>
        <TouchableOpacity style={s.addBtn} onPress={() => nav.navigate('AddItem')}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Chip label="All" active={!cat} onPress={() => setCat(null)} />
        {(cats.data ?? []).map((c: any) => (
          <Chip key={c.id} label={c.name} active={cat === c.id} onPress={() => setCat(cat === c.id ? null : c.id)} />
        ))}
      </View>
      {items.loading ? <Loading /> : (items.data ?? []).map(i => {
        const st = statusOf(i);
        return (
          <ListRow key={i.id}
            title={i.name}
            sub={`${i.category_name ?? 'No category'} · ${fmtQty(i.total_qty ?? 0)} ${i.unit_code ?? ''} · ${money(i.stock_value)}`}
            icon="cube-outline"
            iconColor={st === 'out' ? colors.red : st === 'low' ? colors.orange : colors.primary}
            right={st !== 'ok' ? <Badge text={st === 'out' ? 'OUT' : 'LOW'}
              color={st === 'out' ? '#fff' : colors.orange}
              bg={st === 'out' ? colors.red : colors.orangeBg} /> :
              <Text style={{ fontWeight: '700', color: colors.text }}>{money(i.stock_value)}</Text>}
            onPress={() => nav.navigate('ItemDetail', { id: i.id })} />
        );
      })}
      {!items.loading && !(items.data ?? []).length && <Empty text="No items found" />}
    </Screen>
  );
}

// ================= Add item =================
export function AddItemScreen() {
  const nav = useNavigation<any>();
  const [name, setName] = useState('');
  const [nameUr, setNameUr] = useState('');
  const [catId, setCatId] = useState<string | null>(null);
  const [unitId, setUnitId] = useState<string | null>(null);
  const [minStock, setMinStock] = useState('');
  const [location, setLocation] = useState('');
  const [expiry, setExpiry] = useState(false);
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const cats = useQuery<any[]>(() => listCategories('item'), []);
  const units = useQuery<any[]>(() => listUnits(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);

  const save = async () => {
    if (!name.trim()) { setErr('Item name is required'); return; }
    setBusy(true); setErr('');
    try {
      const id = randomUUID();
      const payload = {
        id, name: name.trim(), name_ur: nameUr.trim() || undefined,
        category_id: catId ?? undefined, unit_id: unitId ?? undefined,
        min_stock: Number(minStock) || 0, storage_location: location.trim() || undefined,
        warehouse_id: warehouseId ?? undefined, tracks_expiry: expiry,
      };
      await db.localItemCreate({ ...payload, created_at: new Date().toISOString() });
      await enqueue('item.create', payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Add New Item</Title>
      <Muted>What do you stock in the mess?</Muted>
      <Card>
        <ErrorBox text={err} />
        <Field label="Item name (English) *" value={name} onChange={setName} placeholder="e.g. Basmati Rice" />
        <Field label="Item name (Urdu) — optional" value={nameUr} onChange={setNameUr} placeholder="مثلاً چاول" />
        <Picker label="Category" value={catId} options={(cats.data ?? []).map((c: any) => ({ id: c.id, label: c.name }))}
          onSelect={id => setCatId(id)} placeholder="Choose category" />
        <Picker label="Unit" value={unitId} options={(units.data ?? []).map((u: any) => ({ id: u.id, label: `${u.name} (${u.code})` }))}
          onSelect={id => setUnitId(id)} placeholder="Choose unit" />
        <Field label="Minimum stock alert (alert when below this)" value={minStock} onChange={setMinStock}
          placeholder="e.g. 5" keyboard="decimal-pad" />
        <Field label="Storage location (optional)" value={location} onChange={setLocation} placeholder="e.g. Store room A" />
        <Picker label="Main warehouse (optional)" value={warehouseId}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={id => setWarehouseId(id)} placeholder="Default" />
        <TouchableOpacity style={s.checkRow} onPress={() => setExpiry(!expiry)}>
          <Ionicons name={expiry ? 'checkbox' : 'square-outline'} size={24}
            color={expiry ? colors.primary : colors.muted} />
          <Text style={{ marginLeft: 10, fontSize: 15, color: colors.text }}>This item has an expiry date</Text>
        </TouchableOpacity>
        <Btn label={busy ? 'Saving…' : 'Save Item'} icon="checkmark" onPress={save} disabled={busy} />
      </Card>
    </Screen>
  );
}

// ================= Item detail =================
export function ItemDetailScreen({ route }: any) {
  const nav = useNavigation<any>();
  const { id } = route.params;
  const item = useQuery<any>(async () => {
    const it = await get<any>(`select i.*, c.name as category_name, u.code as unit_code, u.name as unit_name
      from items i left join categories c on c.id=i.category_id left join units u on u.id=i.unit_id where i.id=?`, [id]);
    return it;
  }, [id]);
  const balances = useQuery<any[]>(() => itemBalances(id), [id]);
  const movements = useQuery<any[]>(() => itemMovements(id), [id]);
  const totalQty = (balances.data ?? []).reduce((s, b) => s + num(b.qty), 0);
  const totalValue = (balances.data ?? []).reduce((s, b) => s + num(b.qty) * num(b.avg_cost), 0);

  if (!item.data) return <Screen><Loading /></Screen>;
  const i = item.data;

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
        <TouchableOpacity onPress={() => nav.goBack()} style={{ marginRight: 10 }}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Title size={18}>{i.name}</Title>
      </View>
      <Muted>{i.category_name ?? 'Uncategorized'} · {i.unit_name ?? i.unit_code ?? ''}</Muted>

      <View style={s.statRow}>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.bigStat}>{fmtQty(totalQty)}</Text>
          <Muted>Total in stock</Muted>
        </Card>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.bigStat}>{money(totalValue)}</Text>
          <Muted>Stock value</Muted>
        </Card>
      </View>

      <SectionTitle>Actions</SectionTitle>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <View style={{ width: '48%', marginRight: '4%' }}>
          <Btn small label="Receive Stock" icon="download-outline" onPress={() => nav.navigate('NewPurchase', { itemId: id })} />
        </View>
        <View style={{ width: '48%' }}>
          <Btn small label="Issue Stock" icon="arrow-up-outline" color={colors.blue} onPress={() => nav.navigate('IssueStock', { itemId: id })} />
        </View>
        <View style={{ width: '48%', marginRight: '4%', marginTop: 8 }}>
          <Btn small outline label="Record Wastage" icon="trash-outline" color={colors.orange} onPress={() => nav.navigate('Wastage', { itemId: id })} />
        </View>
        <View style={{ width: '48%', marginTop: 8 }}>
          <Btn small outline label="Check Stock" icon="checkbox-outline" color={colors.primaryDark}
            onPress={() => nav.navigate('Adjustment', { itemId: id })} />
        </View>
      </View>

      <SectionTitle>Stock by Warehouse</SectionTitle>
      <Card>
        {(balances.data ?? []).length ? (balances.data ?? []).map((b: any) => (
          <Row key={b.warehouse_id} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
            <View>
              <Text style={{ fontWeight: '700', color: colors.text }}>{b.warehouse_name}</Text>
              <Muted>avg {money(b.avg_cost)}/{i.unit_code ?? 'unit'}</Muted>
            </View>
            <Text style={{ fontWeight: '800', color: colors.text }}>{fmtQty(b.qty)} {i.unit_code ?? ''}</Text>
          </Row>
        )) : <Empty text="No stock recorded" />}
      </Card>

      <SectionTitle>Recent Activity</SectionTitle>
      <Card>
        {(movements.data ?? []).length ? (movements.data ?? []).slice(0, 30).map((m: any) => (
          <Row key={m.id} style={{ justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', fontSize: 13, color: colors.text }}>{m.type.replace(/_/g, ' ')}</Text>
              <Muted>{fmtDate(m.occurred_at)} · {m.warehouse_name ?? ''}</Muted>
            </View>
            <Text style={{ fontWeight: '800', color: num(m.qty) < 0 ? colors.red : colors.primary }}>
              {num(m.qty) > 0 ? '+' : ''}{fmtQty(m.qty)}
            </Text>
          </Row>
        )) : <Empty text="No movements yet" />}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card,
    borderRadius: 12, paddingHorizontal: 12, height: 46, borderWidth: 1, borderColor: colors.border },
  addBtn: { width: 46, height: 46, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  checkRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  statRow: { flexDirection: 'row', gap: 10 },
  bigStat: { fontSize: 20, fontWeight: '800', color: colors.text },
});
