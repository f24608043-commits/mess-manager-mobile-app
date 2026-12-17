import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../auth';
import { useQuery } from '../hooks';
import { api, getAuthToken } from '../api';
import { all, get } from '../db';
import { colors, money, num, qty as fmtQty, today, todayLabel, greeting, fmtDate, monthKey } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, Chip, Stat, ListRow, Empty, Loading, Badge } from '../components';
import { listItems, stockStatus } from '../catalog';
import { useSync } from '../sync';

type Period = 'daily' | 'weekly' | 'monthly';

export default function HomeScreen() {
  const nav = useNavigation<any>();
  const { user, org } = useAuth();
  const sync = useSync();
  const [period, setPeriod] = useState<Period>('daily');
  const [dash, setDash] = useState<any>(null);
  const [dashTried, setDashTried] = useState(false);

  const meals = useQuery<any[]>(() =>
    all(`select m.*, r.name as recipe_name from meals m left join recipes r on r.id=m.recipe_id
         where m.meal_date = ? order by m.meal_type`, [today()]), []);
  const lowItems = useQuery<any[]>(async () => {
    const items = await listItems();
    const out: any[] = [];
    for (const i of items) {
      const st = await stockStatus(i);
      if (st !== 'ok') out.push({ ...i, status: st });
    }
    return out.slice(0, 8);
  }, []);
  const localStats = useQuery<any>(async () => {
    const val = await get<any>(`select coalesce(sum(qty*avg_cost),0) v from stock_balances`);
    const itemsCount = await get<any>(`select count(*) n from items where is_active=1`);
    const spend = await get<any>(`select coalesce(sum(amount),0) v from expenses where expense_date like ?`, [`${monthKey()}%`]);
    const unpaid = await get<any>(`select coalesce(sum(total-amount_paid),0) v from purchases where status in ('unpaid','partial')`);
    return {
      stockValue: num(val?.v), items: num(itemsCount?.n), monthlySpend: num(spend?.v),
      unpaid: num(unpaid?.v),
    };
  }, []);

  // try online dashboard once per period when online
  React.useEffect(() => {
    if (!sync.online) { setDash(null); setDashTried(true); return; }
    setDashTried(false);
    api.get(`/dashboard?period=${period}`).then(d => { setDash(d); setDashTried(true); })
      .catch(() => setDashTried(true));
  }, [period, sync.online]);

  const d = dash ?? {};
  const stats = {
    stockValue: dash ? num(d.stock_value ?? d.stockValue) : localStats.data?.stockValue ?? 0,
    mealCost: dash ? num(d.meal_cost ?? d.mealCost ?? d.today_meal_cost) : 0,
    spend: dash ? num(d.spend ?? d.monthly_spend ?? d.expenses) : localStats.data?.monthlySpend ?? 0,
    items: dash ? num(d.items ?? d.item_count) : localStats.data?.items ?? 0,
    low: lowItems.data?.length ?? num(d.low_stock ?? d.low_stock_count),
    served: dash ? num(d.people_served ?? d.served ?? d.meals_served) : 0,
    pending: localStats.data?.unpaid ?? num(d.pending_payments ?? d.unpaid),
  };

  const quick = [
    { label: 'Receive Stock', icon: 'download-outline' as const, route: 'NewPurchase', color: colors.primary },
    { label: 'Cook Meal', icon: 'restaurant-outline' as const, route: 'MealsTab', color: colors.blue },
    { label: 'Issue Stock', icon: 'arrow-up-outline' as const, route: 'Issues', color: colors.orange },
    { label: 'Add Expense', icon: 'cash-outline' as const, route: 'Expenses', color: colors.red },
  ];

  return (
    <Screen>
      {/* header */}
      <View style={s.header}>
        <View>
          <Text style={s.hello}>{greeting()}, {user?.display_name?.split(' ')[0] ?? 'there'}</Text>
          <Muted style={{ color: 'rgba(255,255,255,0.8)' }}>{todayLabel()}</Muted>
        </View>
        <View style={s.orgBadge}>
          <Ionicons name="business" size={14} color="#fff" />
          <Text style={s.orgText}>{org?.name ?? 'Mess'}</Text>
        </View>
      </View>

      {/* period toggle */}
      <View style={s.toggle}>
        {(['daily', 'weekly', 'monthly'] as Period[]).map(p => (
          <TouchableOpacity key={p} style={[s.tBtn, period === p && s.tBtnOn]} onPress={() => setPeriod(p)}>
            <Text style={[s.tText, period === p && { color: '#fff' }]}>{p[0].toUpperCase() + p.slice(1)}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* stats */}
      <View style={s.statsWrap}>
        <Stat label="Stock Value" value={money(stats.stockValue)} icon="cube-outline" onPress={() => nav.navigate('StockTab')} />
        <Stat label="Meal Cost" value={money(stats.mealCost)} icon="restaurant-outline" color={colors.blue} onPress={() => nav.navigate('MealsTab')} />
        <Stat label="Spend" value={money(stats.spend)} icon="wallet-outline" color={colors.orange} onPress={() => nav.navigate('Expenses')} />
        <Stat label="Items" value={String(stats.items)} icon="nutrition-outline" color={colors.primaryDark} onPress={() => nav.navigate('StockTab')} />
        <Stat label="Low Stock" value={String(stats.low)} icon="warning-outline" color={stats.low ? colors.orange : colors.muted} onPress={() => nav.navigate('StockTab')} />
        <Stat label="Served" value={String(stats.served)} icon="people-outline" color={colors.blue} onPress={() => nav.navigate('MealsTab')} />
        <Stat label="Pending Pay" value={money(stats.pending)} icon="card-outline" color={colors.red} onPress={() => nav.navigate('Suppliers')} />
      </View>

      {/* quick actions */}
      <SectionTitle>Quick Actions</SectionTitle>
      <View style={s.quickWrap}>
        {quick.map(q => (
          <TouchableOpacity key={q.label} style={s.quick} onPress={() => nav.navigate(q.route)} activeOpacity={0.8}>
            <View style={[s.quickIcon, { backgroundColor: q.color }]}>
              <Ionicons name={q.icon} size={24} color="#fff" />
            </View>
            <Text style={s.quickText}>{q.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* today's meals */}
      <SectionTitle>Today's Meals</SectionTitle>
      <Card>
        {meals.loading ? <Loading /> : (meals.data?.length ? meals.data.map((m: any) => (
          <Row key={m.id} style={{ paddingVertical: 6 }}>
            <Badge text={(m.meal_type ?? 'meal').toUpperCase()} color={colors.primaryDark} bg={colors.primaryLight} />
            <View style={{ flex: 1, marginLeft: 10 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{m.name}</Text>
              <Muted>{m.planned_servings ? `${m.planned_servings} servings` : ''} {m.cook_name ? `· ${m.cook_name}` : ''}</Muted>
            </View>
            <Badge
              text={m.status === 'completed' ? 'Done' : m.status === 'preparing' ? 'Cooking' : 'Planned'}
              color={m.status === 'completed' ? colors.primary : m.status === 'preparing' ? colors.orange : colors.muted}
              bg={m.status === 'completed' ? colors.primaryLight : m.status === 'preparing' ? colors.orangeBg : colors.bg} />
          </Row>
        )) : <Empty text="No meals planned for today" />)}
        <TouchableOpacity onPress={() => nav.navigate('MealsTab')} style={{ marginTop: 6 }}>
          <Text style={{ color: colors.primary, fontWeight: '700', textAlign: 'center' }}>Open Meal Planner →</Text>
        </TouchableOpacity>
      </Card>

      {/* stock alerts */}
      <SectionTitle>Stock Alerts</SectionTitle>
      <Card>
        {lowItems.loading ? <Loading /> : (lowItems.data?.length ? lowItems.data.map((i: any) => (
          <ListRow key={i.id}
            icon={i.status === 'out' ? 'close-circle' : 'warning'}
            iconColor={i.status === 'out' ? colors.red : colors.orange}
            title={i.name}
            sub={`${fmtQty(i.total_qty)} ${i.unit_code ?? ''} left · min ${fmtQty(i.min_stock)}`}
            right={<Badge text={i.status === 'out' ? 'OUT' : 'LOW'} color={i.status === 'out' ? '#fff' : colors.orange}
              bg={i.status === 'out' ? colors.red : colors.orangeBg} />}
            onPress={() => nav.navigate('ItemDetail', { id: i.id })} />
        )) : <Empty text="All stock levels OK" />)}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: colors.primaryDark, marginHorizontal: -16, marginTop: -16, padding: 20, paddingTop: 24, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, marginBottom: 14 },
  hello: { fontSize: 20, fontWeight: '800', color: '#fff' },
  orgBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  orgText: { color: '#fff', fontWeight: '700', fontSize: 12, marginLeft: 5 },
  toggle: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 12, padding: 4, marginBottom: 14 },
  tBtn: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tBtnOn: { backgroundColor: colors.primary },
  tText: { fontWeight: '700', color: colors.muted, fontSize: 13 },
  statsWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  quickWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 8 },
  quick: { width: '48%', backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 10,
    alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 1 },
  quickIcon: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  quickText: { fontWeight: '700', color: colors.text, fontSize: 13, textAlign: 'center' },
});
