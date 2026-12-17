import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import { all, get } from '../db';
import * as db from '../db';
import { listItems, listSuppliers, listWarehouses, defaultWarehouseId } from '../catalog';
import { colors, money, num, qty as fmtQty, fmtDate, today } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, ListRow, Empty, Loading, Badge, Picker, Field, Btn, ErrorBox } from '../components';
import { enqueue } from '../sync';

// ================= Purchases list =================
export function PurchaseListScreen() {
  const nav = useNavigation<any>();
  const purchases = useQuery<any[]>(() =>
    all(`select p.*, s.name as supplier_name from purchases p
         left join suppliers s on s.id=p.supplier_id order by p.created_at desc limit 200`), []);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Purchases</Title>
        <TouchableOpacity style={s.fab} onPress={() => nav.navigate('NewPurchase')}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      {purchases.loading ? <Loading /> : (purchases.data ?? []).map(p => (
        <ListRow key={p.id}
          icon="cart-outline"
          title={`${p.invoice_no || 'Purchase'} · ${p.supplier_name ?? 'No supplier'}`}
          sub={`${fmtDate(p.purchase_date ?? p.created_at)} · ${money(p.total)}`}
          right={<Badge
            text={p.status === 'paid' ? 'PAID' : p.status === 'partial' ? 'PARTIAL' : 'UNPAID'}
            color={p.status === 'paid' ? '#fff' : p.status === 'partial' ? colors.orange : colors.red}
            bg={p.status === 'paid' ? colors.primary : p.status === 'partial' ? colors.orangeBg : colors.redBg} />}
          onPress={() => nav.navigate('PurchaseDetail', { id: p.id })} />
      ))}
      {!purchases.loading && !(purchases.data ?? []).length && <Empty text="No purchases yet — tap + to receive stock" />}
    </Screen>
  );
}

// ================= New purchase =================
interface Line { key: string; item_id: string | null; qty: string; price: string }

export function NewPurchaseScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetItem = route?.params?.itemId as string | undefined;
  const [invoice, setInvoice] = useState('');
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [transport, setTransport] = useState('');
  const [discount, setDiscount] = useState('');
  const [paid, setPaid] = useState('');
  const [method, setMethod] = useState('cash');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([{ key: '1', item_id: presetItem ?? null, qty: '', price: '' }]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useQuery<any[]>(() => listItems(), []);
  const suppliers = useQuery<any[]>(() => listSuppliers(), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  React.useEffect(() => { if (!warehouseId) defaultWarehouseId().then(id => id && setWarehouseId(id)); }, []);

  const itemOpts = (items.data ?? []).map(i => ({
    id: i.id, label: i.name, sub: `${i.unit_code ?? ''} · avg ${money((i.stock_value ?? 0) / Math.max(num(i.total_qty), 0.0001))}`,
  }));
  const subtotal = lines.reduce((s, l) => s + num(l.qty) * num(l.price), 0);
  const total = Math.round((subtotal + num(transport) - num(discount)) * 100) / 100;
  const remaining = Math.round((total - num(paid)) * 100) / 100;

  const setLine = (key: string, patch: Partial<Line>) =>
    setLines(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l));

  const save = async () => {
    if (!invoice.trim()) { setErr('Invoice number is required'); return; }
    const valid = lines.filter(l => l.item_id && num(l.qty) > 0);
    if (!valid.length) { setErr('Add at least one item with quantity'); return; }
    if (!warehouseId) { setErr('Select a warehouse'); return; }
    setBusy(true); setErr('');
    try {
      const id = randomUUID();
      const payload = {
        id, invoice_no: invoice.trim(), supplier_id: supplierId ?? undefined,
        purchase_date: date, transport: num(transport), discount: num(discount),
        amount_paid: num(paid), payment_method: method, notes: notes.trim() || undefined,
        warehouse_id: warehouseId,
        items: valid.map(l => ({
          id: randomUUID(), item_id: l.item_id, qty: num(l.qty), unit_price: num(l.price),
          movement_id: `${id}:mv:${l.item_id}:${randomUUID().slice(0, 8)}`,
        })),
      };
      // local projection
      const subtotalL = valid.reduce((s, l) => s + num(l.qty) * num(l.price), 0);
      const totalL = Math.round((subtotalL + num(transport) - num(discount)) * 100) / 100;
      const paidL = Math.min(Math.max(num(paid), 0), totalL);
      await db.localPurchase({
        ...payload, org_id: null, subtotal: Math.round(subtotalL * 100) / 100,
        total: totalL, amount_paid: paidL,
        status: paidL >= totalL ? 'paid' : paidL > 0 ? 'partial' : 'unpaid',
        payment_method: method, created_at: new Date().toISOString(),
        initial_payment_id: paidL > 0 && supplierId ? randomUUID() : undefined,
      });
      await enqueue('purchase.create', payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed to save'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Receive Stock</Title>
      <Muted>Record a purchase from a supplier</Muted>
      <Card>
        <ErrorBox text={err} />
        <Field label="Invoice / Bill number *" value={invoice} onChange={setInvoice} placeholder="e.g. INV-1024" />
        <Picker label="Supplier" value={supplierId} options={(suppliers.data ?? []).map((s: any) => ({ id: s.id, label: s.name }))}
          onSelect={id => setSupplierId(id)} placeholder="Choose supplier" />
        <Field label="Purchase date (YYYY-MM-DD)" value={date} onChange={setDate} placeholder={today()} />
        <Picker label="Warehouse to receive into *" value={warehouseId}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={id => setWarehouseId(id)} placeholder="Choose warehouse" />
      </Card>

      <SectionTitle>Items</SectionTitle>
      <Card>
        {lines.map((l, idx) => {
          const it = (items.data ?? []).find(i => i.id === l.item_id);
          const lineTotal = num(l.qty) * num(l.price);
          return (
            <View key={l.key} style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 10, marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontWeight: '700', color: colors.muted, marginRight: 8 }}>#{idx + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Picker value={l.item_id} placeholder="Choose item…"
                    options={itemOpts}
                    onSelect={id => setLine(l.key, { item_id: id })} />
                </View>
                {lines.length > 1 && (
                  <TouchableOpacity onPress={() => setLines(ls => ls.filter(x => x.key !== l.key))} style={{ marginLeft: 6 }}>
                    <Ionicons name="trash-outline" size={20} color={colors.red} />
                  </TouchableOpacity>
                )}
              </View>
              <View style={{ flexDirection: 'row' }}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Field label={`Qty ${it?.unit_code ? `(${it.unit_code})` : ''}`} value={l.qty}
                    onChange={v => setLine(l.key, { qty: v })} keyboard="decimal-pad" placeholder="0" />
                </View>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Field label="Price each (Rs.)" value={l.price}
                    onChange={v => setLine(l.key, { price: v })} keyboard="decimal-pad" placeholder="0" />
                </View>
                <View style={{ justifyContent: 'flex-end', paddingBottom: 12, minWidth: 80 }}>
                  <Text style={{ fontWeight: '800', color: colors.primary }}>{money(lineTotal)}</Text>
                </View>
              </View>
            </View>
          );
        })}
        <Btn small outline label="+ Add another item" icon="add" color={colors.primary}
          onPress={() => setLines(ls => [...ls, { key: String(Date.now()), item_id: null, qty: '', price: '' }])} />
      </Card>

      <SectionTitle>Payment</SectionTitle>
      <Card>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Field label="Transport (Rs.)" value={transport} onChange={setTransport} keyboard="decimal-pad" placeholder="0" />
          </View>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Field label="Discount (Rs.)" value={discount} onChange={setDiscount} keyboard="decimal-pad" placeholder="0" />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Paid now (Rs.)" value={paid} onChange={setPaid} keyboard="decimal-pad" placeholder="0" />
          </View>
        </View>
        <Picker label="Payment method" value={method}
          options={['cash', 'bank_transfer', 'cheque', 'card', 'other'].map(m => ({ id: m, label: m.replace(/_/g, ' ') }))}
          onSelect={id => setMethod(id)} />
        <Field label="Notes (optional)" value={notes} onChange={setNotes} placeholder="e.g. bags torn, returned" multiline />
      </Card>

      <Card style={{ backgroundColor: colors.primaryLight }}>
        <Row style={{ justifyContent: 'space-between' }}><Muted>Subtotal</Muted><Text style={{ fontWeight: '700' }}>{money(subtotal)}</Text></Row>
        <Row style={{ justifyContent: 'space-between' }}><Muted>Transport − Discount</Muted><Text style={{ fontWeight: '700' }}>{money(num(transport) - num(discount))}</Text></Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
          <Text style={{ fontWeight: '800', fontSize: 16, color: colors.primaryDark }}>Total</Text>
          <Text style={{ fontWeight: '800', fontSize: 18, color: colors.primaryDark }}>{money(total)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <Muted>Remaining to pay</Muted>
          <Text style={{ fontWeight: '800', color: remaining > 0 ? colors.orange : colors.primary }}>{money(remaining)}</Text>
        </Row>
      </Card>

      <Btn label={busy ? 'Saving…' : 'Save Purchase & Update Stock'} icon="checkmark-circle" onPress={save} disabled={busy} />
    </Screen>
  );
}

// ================= Purchase detail =================
export function PurchaseDetailScreen({ route }: any) {
  const nav = useNavigation<any>();
  const { id } = route.params;
  const purchase = useQuery<any>(async () => {
    const p = await get<any>(`select p.*, s.name as supplier_name from purchases p
      left join suppliers s on s.id=p.supplier_id where p.id=?`, [id]);
    return p;
  }, [id]);
  const pItems = useQuery<any[]>(() =>
    all(`select pi.*, i.name as item_name, u.code as unit_code from purchase_items pi
         left join items i on i.id=pi.item_id left join units u on u.id=pi.unit_id
         where pi.purchase_id=?`, [id]), [id]);
  const payments = useQuery<any[]>(() =>
    all(`select * from supplier_payments where purchase_id=? order by paid_at desc`, [id]), [id]);

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('cash');
  const [showPay, setShowPay] = useState(false);
  const [err, setErr] = useState('');

  if (!purchase.data) return <Screen><Loading /></Screen>;
  const p = purchase.data;
  const remaining = Math.round((num(p.total) - num(p.amount_paid)) * 100) / 100;

  const recordPayment = async () => {
    if (num(payAmount) <= 0) { setErr('Enter amount'); return; }
    const payId = randomUUID();
    const payload = {
      id: payId, supplier_id: p.supplier_id, purchase_id: p.id,
      amount: num(payAmount), method: payMethod, note: `against invoice ${p.invoice_no}`,
    };
    await db.localPayment({ ...payload, paid_at: new Date().toISOString() });
    await enqueue('payment.create', payload);
    setPayAmount(''); setShowPay(false); setErr('');
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
        <TouchableOpacity onPress={() => nav.goBack()} style={{ marginRight: 10 }}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Title size={18}>{p.invoice_no || 'Purchase'}</Title>
      </View>
      <Muted>{p.supplier_name ?? 'No supplier'} · {fmtDate(p.purchase_date ?? p.created_at)}</Muted>

      <Card>
        {(pItems.data ?? []).map((pi: any) => (
          <Row key={pi.id} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{pi.item_name ?? pi.item_id}</Text>
              <Muted>{fmtQty(pi.qty)} × {money(pi.unit_price)}</Muted>
            </View>
            <Text style={{ fontWeight: '800', color: colors.text }}>{money(pi.total)}</Text>
          </Row>
        ))}
        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, marginTop: 8, paddingTop: 8 }}>
          <Row style={{ justifyContent: 'space-between' }}><Muted>Subtotal</Muted><Text style={{ fontWeight: '700' }}>{money(p.subtotal)}</Text></Row>
          <Row style={{ justifyContent: 'space-between' }}><Muted>Transport</Muted><Text style={{ fontWeight: '700' }}>{money(p.transport)}</Text></Row>
          <Row style={{ justifyContent: 'space-between' }}><Muted>Discount</Muted><Text style={{ fontWeight: '700' }}>{money(p.discount)}</Text></Row>
          <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
            <Text style={{ fontWeight: '800', fontSize: 16 }}>Total</Text>
            <Text style={{ fontWeight: '800', fontSize: 18, color: colors.primaryDark }}>{money(p.total)}</Text>
          </Row>
          <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
            <Muted>Paid</Muted>
            <Text style={{ fontWeight: '800', color: colors.primary }}>{money(p.amount_paid)}</Text>
          </Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <Muted>Remaining</Muted>
            <Text style={{ fontWeight: '800', color: remaining > 0 ? colors.red : colors.primary }}>{money(remaining)}</Text>
          </Row>
        </View>
      </Card>

      <SectionTitle>Payments</SectionTitle>
      <Card>
        {(payments.data ?? []).map((pay: any) => (
          <Row key={pay.id} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
            <View>
              <Text style={{ fontWeight: '700', color: colors.text }}>{money(pay.amount)}</Text>
              <Muted>{pay.method?.replace(/_/g, ' ')} · {fmtDate(pay.paid_at)}</Muted>
            </View>
          </Row>
        ))}
        {!(payments.data ?? []).length && <Muted>No payments recorded</Muted>}
      </Card>

      {remaining > 0 && p.supplier_id && (
        <>
          {!showPay ? (
            <Btn label="Record Payment" icon="cash-outline" color={colors.orange} onPress={() => setShowPay(true)} />
          ) : (
            <Card>
              <ErrorBox text={err} />
              <Field label={`Amount (max ${money(remaining)})`} value={payAmount} onChange={setPayAmount} keyboard="decimal-pad" />
              <Picker label="Method" value={payMethod}
                options={['cash', 'bank_transfer', 'cheque', 'card', 'other'].map(m => ({ id: m, label: m.replace(/_/g, ' ') }))}
                onSelect={id => setPayMethod(id)} />
              <Btn label="Save Payment" icon="checkmark" onPress={recordPayment} />
              <Btn small outline label="Cancel" onPress={() => setShowPay(false)} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  fab: { width: 42, height: 42, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center' },
});
