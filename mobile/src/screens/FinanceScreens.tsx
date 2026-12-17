import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import { all, get } from '../db';
import * as db from '../db';
import { listCategories } from '../catalog';
import { colors, money, num, fmtDate, today, monthKey } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, ListRow, Empty, Loading, Badge, Picker, Field, Btn, ErrorBox, Chip } from '../components';
import { enqueue } from '../sync';
import { api } from '../api';
import { useSync } from '../sync';

// ================= Expenses =================
export function ExpensesScreen() {
  const nav = useNavigation<any>();
  const [showForm, setShowForm] = useState(false);
  const [month, setMonth] = useState(monthKey());
  const rows = useQuery<any[]>(() =>
    all(`select e.*, c.name as category_name from expenses e
         left join categories c on c.id=e.category_id
         where e.expense_date like ? order by e.expense_date desc, e.created_at desc limit 300`, [`${month}%`]), [month]);
  const cats = useQuery<any[]>(() => listCategories('expense'), []);
  const total = (rows.data ?? []).reduce((s, r) => s + num(r.amount), 0);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Title>Expenses</Title>
        <TouchableOpacity style={s.fab} onPress={() => setShowForm(!showForm)}>
          <Ionicons name={showForm ? 'close' : 'add'} size={22} color="#fff" />
        </TouchableOpacity>
      </View>
      <Field label="Month (YYYY-MM)" value={month} onChange={setMonth} placeholder={monthKey()} />
      {showForm && <ExpenseForm cats={cats.data ?? []} onDone={() => setShowForm(false)} />}
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontWeight: '800', color: colors.text }}>Total this month</Text>
          <Text style={{ fontWeight: '800', fontSize: 18, color: colors.primaryDark }}>{money(total)}</Text>
        </Row>
      </Card>
      {rows.loading ? <Loading /> : (rows.data ?? []).map(e => (
        <ListRow key={e.id} icon="cash-outline" iconColor={colors.orange}
          title={e.description || e.category_name || 'Expense'}
          sub={`${fmtDate(e.expense_date)} · ${e.method?.replace(/_/g, ' ') ?? ''}`}
          right={<Text style={{ fontWeight: '800', color: colors.red }}>{money(e.amount)}</Text>} />
      ))}
      {!rows.loading && !(rows.data ?? []).length && <Empty text="No expenses this month" />}
    </Screen>
  );
}

function ExpenseForm({ cats, onDone }: { cats: any[]; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [catId, setCatId] = useState<string | null>(null);
  const [method, setMethod] = useState('cash');
  const [date, setDate] = useState(today());
  const [err, setErr] = useState('');

  const save = async () => {
    if (num(amount) <= 0) { setErr('Enter amount'); return; }
    const id = randomUUID();
    const payload = {
      id, category_id: catId ?? undefined, amount: num(amount),
      expense_date: date || undefined, method, description: desc.trim() || undefined,
    };
    await db.localExpense(payload);
    await enqueue('expense.create', payload);
    onDone();
  };

  return (
    <Card>
      <ErrorBox text={err} />
      <Field label="Amount (Rs.) *" value={amount} onChange={setAmount} keyboard="decimal-pad" placeholder="0" />
      <Field label="What was it for?" value={desc} onChange={setDesc} placeholder="e.g. Gas cylinder, Vegetables" />
      <Picker label="Category" value={catId} options={cats.map((c: any) => ({ id: c.id, label: c.name }))}
        onSelect={id => setCatId(id)} placeholder="Choose category" />
      <Picker label="Paid by" value={method}
        options={['cash', 'bank_transfer', 'cheque', 'card', 'other'].map(m => ({ id: m, label: m.replace(/_/g, ' ') }))}
        onSelect={id => setMethod(id)} />
      <Field label="Date (YYYY-MM-DD)" value={date} onChange={setDate} />
      <Btn label="Save Expense" icon="checkmark" onPress={save} />
    </Card>
  );
}

// ================= Budgets =================
export function BudgetsScreen() {
  const sync = useSync();
  const month = monthKey();
  const budgets = useQuery<any[]>(() => all(`select * from budgets order by month desc limit 24`), []);
  const expenses = useQuery<any>(async () => {
    const r = await get<any>(`select coalesce(sum(amount),0) v from expenses where expense_date like ?`, [`${month}%`]);
    return num(r?.v);
  }, [month]);
  const [amount, setAmount] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const current = (budgets.data ?? []).find(b => String(b.month).startsWith(month));
  const spent = expenses.data ?? 0;
  const budgetAmt = num(current?.amount);
  const pct = budgetAmt > 0 ? Math.min(Math.round((spent / budgetAmt) * 100), 100) : 0;

  const save = async () => {
    if (num(amount) <= 0) { setErr('Enter budget amount'); return; }
    setBusy(true); setErr('');
    try {
      await db.localBudgetSet({ month, amount: num(amount), org_id: null });
      await enqueue('budget.set', { month, amount: num(amount) });
      setAmount('');
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Budgets</Title>
      <Muted>Monthly spending limit</Muted>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <Muted>This month ({month})</Muted>
            <Text style={{ fontWeight: '800', fontSize: 22, color: colors.text }}>{money(budgetAmt || '—')}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Muted>Spent</Muted>
            <Text style={{ fontWeight: '800', fontSize: 18, color: spent > budgetAmt && budgetAmt ? colors.red : colors.primaryDark }}>
              {money(spent)}
            </Text>
            <Muted>{budgetAmt ? `${pct}% used` : ''}</Muted>
          </View>
        </Row>
        {budgetAmt > 0 && (
          <View style={{ height: 10, backgroundColor: colors.border, borderRadius: 6, marginTop: 12, overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${pct}%`, backgroundColor: pct > 90 ? colors.red : pct > 70 ? colors.orange : colors.primary }} />
          </View>
        )}
      </Card>
      <Card>
        <ErrorBox text={err} />
        <Field label={`Set budget for ${month} (Rs.)`} value={amount} onChange={setAmount} keyboard="decimal-pad"
          placeholder={current ? `Current: ${money(current.amount)}` : 'e.g. 50000'} />
        <Btn label={busy ? 'Saving…' : 'Save Budget'} icon="checkmark" onPress={save} disabled={busy} />
        {!sync.online && <Muted>Budget will sync when back online.</Muted>}
      </Card>
      <SectionTitle>Previous Months</SectionTitle>
      <Card>
        {(budgets.data ?? []).filter(b => !String(b.month).startsWith(month)).slice(0, 12).map(b => (
          <Row key={b.id ?? b.month} style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
            <Muted>{String(b.month).slice(0, 7)}</Muted>
            <Text style={{ fontWeight: '700', color: colors.text }}>{money(b.amount)}</Text>
          </Row>
        ))}
        {!(budgets.data ?? []).filter(b => !String(b.month).startsWith(month)).length && <Muted>No older budgets</Muted>}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  fab: { width: 42, height: 42, borderRadius: 12, backgroundColor: colors.primary,
    alignItems: 'center', justifyContent: 'center' },
});
