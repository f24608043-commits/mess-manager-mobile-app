import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '../hooks';
import { all } from '../db';
import { useLang } from '../i18n';
import { colors, num, qty as fmtQty, fmtDate, today, addDays } from '../theme';
import { Screen, Card, Row, Muted, SectionTitle, Chip, ListRow, Empty, Loading, Badge, AppHeader } from '../components';

// Unified activity feed over the stock_movements ledger.
const TYPE_FILTERS: [string, string][] = [
  ['all', 'All'], ['in', 'Received'], ['out', 'Used'], ['meal', 'Meal'],
  ['return', 'Returned'], ['wastage', 'Wastage'], ['adjust', 'Adjust'], ['donation', 'Donation'],
];

function typeGroup(type: string): string {
  if (type === 'receive') return 'in';
  if (type === 'issue') return 'out';
  if (type === 'meal_issue') return 'meal';
  if (type === 'meal_return' || type === 'return') return 'return';
  if (type === 'wastage') return 'wastage';
  if (type === 'adjustment') return 'adjust';
  if (type === 'transfer_in' || type === 'transfer_out' || type === 'opening') return 'in';
  return 'all';
}

const DATE_FILTERS: [string, string][] = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', '7 days'],
  ['month', 'This month'], ['all', 'All time'],
];

function dateRange(key: string): [string | null, string | null] {
  const t = today();
  switch (key) {
    case 'today': return [t, t];
    case 'yesterday': { const y = addDays(t, -1); return [y, y]; }
    case 'week': return [addDays(t, -7), t];
    case 'month': return [`${t.slice(0, 7)}-01`, t];
    default: return [null, null];
  }
}

const TYPE_LABEL: Record<string, string> = {
  receive: 'Received', opening: 'Opening', issue: 'Used', meal_issue: 'Meal issue',
  meal_return: 'Meal return', return: 'Return', wastage: 'Wastage',
  adjustment: 'Adjustment', transfer_in: 'Transfer in', transfer_out: 'Transfer out',
};

export default function ActivityScreen() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const [typeF, setTypeF] = useState('all');
  const [dateF, setDateF] = useState('week');
  const [q, setQ] = useState('');

  const [from, to] = dateRange(dateF);
  const rows = useQuery<any[]>(() => {
    const params: any[] = [];
    let where = 'where 1=1';
    if (from) { where += ' and substr(m.occurred_at,1,10) >= ?'; params.push(from); }
    if (to) { where += ' and substr(m.occurred_at,1,10) <= ?'; params.push(to); }
    if (q) { where += ` and (i.name like ? or ifnull(i.name_ur,'') like ?)`; params.push(`%${q}%`, `%${q}%`); }
    return all(
      `select m.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code,
              w.name as warehouse_name, r.received_from as receipt_from,
              s.purpose as issue_purpose, s.issued_to as issue_to
       from stock_movements m
       join items i on i.id=m.item_id
       left join units u on u.id=i.unit_id
       left join warehouses w on w.id=m.warehouse_id
       left join receipts r on m.ref_type='receipt' and r.id=m.ref_id
       left join stock_issues s on m.ref_type='issue' and s.id=m.ref_id
       ${where} order by m.occurred_at desc, m.rowid desc limit 500`, params);
  }, [typeF, dateF, q]);

  let list = rows.data ?? [];
  if (typeF !== 'all') list = list.filter(m => typeGroup(m.type) === typeF);
  // group consecutive rows by day for readability
  const groups: { day: string; rows: any[] }[] = [];
  for (const m of list) {
    const day = (m.occurred_at ?? '').slice(0, 10);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.rows.push(m);
    else groups.push({ day, rows: [m] });
  }

  return (
    <Screen>
      <AppHeader title={t('activity')} />
      <View style={s.search}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput style={{ flex: 1, marginLeft: 8, fontSize: 15, color: colors.text }}
          placeholder={t('search')} placeholderTextColor={colors.muted}
          value={q} onChangeText={setQ} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {TYPE_FILTERS.map(([k, l]) => (
          <Chip key={k} label={l} active={typeF === k} onPress={() => setTypeF(k)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 8 }}>
        {DATE_FILTERS.map(([k, l]) => (
          <Chip key={k} label={l} active={dateF === k} color={colors.primaryDark}
            onPress={() => setDateF(k)} />
        ))}
      </View>
      {rows.loading ? <Loading /> : groups.map(g => (
        <View key={g.day}>
          <SectionTitle>{g.day === today() ? `${t('today')} — ${fmtDate(g.day)}` : fmtDate(g.day)}</SectionTitle>
          <Card>
            {g.rows.map(m => {
              const delta = num(m.qty);
              const inbound = delta > 0;
              const label = TYPE_LABEL[m.type] ?? m.type.replace(/_/g, ' ');
              const ctx = m.receipt_from ?? m.issue_purpose ?? m.issue_to ?? m.note ?? '';
              return (
                <Row key={m.id} style={{ justifyContent: 'space-between', paddingVertical: 7,
                  borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', fontSize: 14, color: colors.text }}>
                      {label} — {m.item_name}
                    </Text>
                    <Muted numberOfLines={1}>
                      {ctx}{ctx && m.warehouse_name ? ' · ' : ''}{m.warehouse_name ?? ''}
                    </Muted>
                  </View>
                  <Text style={{ fontWeight: '800', color: inbound ? colors.primary : colors.red }}>
                    {inbound ? '+' : '−'}{fmtQty(Math.abs(delta))} {m.unit_code ?? ''}
                  </Text>
                </Row>
              );
            })}
          </Card>
        </View>
      ))}
      {!rows.loading && !list.length && <Empty text={t('empty')} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card,
    borderRadius: 12, paddingHorizontal: 12, height: 44, borderWidth: 1,
    borderColor: colors.border, marginBottom: 10 },
});
