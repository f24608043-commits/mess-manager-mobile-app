import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '../hooks';
import { all, get, planDishes, mealRequirements, mealIssue, defaultWarehouseId } from '../db';
import { useLang } from '../i18n';
import { colors, num, qty as fmtQty, greeting, todayLabel, today, fmtDateTime } from '../theme';
import { Card, Row, Muted, SectionTitle, Badge, Loading, Empty, Btn } from '../components';

// ================= Dashboard =================
export default function HomeScreen() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const d = today();
  const [preparing, setPreparing] = useState<string | null>(null);

  const prepareMeal = async (planId: string, mealType: string, dishName: string) => {
    setPreparing(planId);
    try {
      const dishes = await planDishes(planId);
      const reqs = await mealRequirements(
        dishes.map(d => ({ recipe_id: d.recipe_id, custom_name: d.custom_name })),
        100,
        await defaultWarehouseId()
      );
      
      const hasShortage = reqs.some(r => r.shortage > 0.01);
      if (hasShortage) {
        const shortItems = reqs.filter(r => r.shortage > 0.01).map(r => `${r.name}: need ${fmtQty(r.required)}, have ${fmtQty(r.available)}`).join('\n');
        Alert.alert('Insufficient Stock', `Missing items:\n${shortItems}`);
        setPreparing(null);
        return;
      }

      await mealIssue({
        name: dishName,
        meal_date: d,
        meal_type: mealType,
        planned_servings: 100,
        dishes: dishes.map(d => ({ recipe_id: d.recipe_id, custom_name: d.custom_name })),
        ingredients: reqs.map(r => ({ item_id: r.item_id, qty: r.required })),
      });
      Alert.alert('Meal Prepared', `Stock deducted for ${dishName}`);
    } catch (e: any) {
      Alert.alert('Error', String(e.message || e));
    } finally {
      setPreparing(null);
    }
  };

  const stats = useQuery<any>(async () => {
    const total = await get<{ n: number }>(`select count(*) n from items where is_active=1`);
    const inStock = await get<{ n: number }>(
      `select count(distinct sb.item_id) n from stock_balances sb
       join items i on i.id=sb.item_id where i.is_active=1 and sb.qty>0`);
    const low = await get<{ n: number }>(
      `select count(*) n from items i where i.is_active=1 and i.min_stock>0
         and (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id)
             <= i.min_stock
         and (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) > 0`);
    const out = await get<{ n: number }>(
      `select count(*) n from items i where i.is_active=1
         and (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) <= 0
         and exists(select 1 from stock_movements m where m.item_id=i.id)`);
    const recvToday = await get<{ n: number }>(
      `select count(distinct item_id) n from stock_movements
       where type='receive' and substr(occurred_at,1,10)=?`, [d]);
    const usedToday = await get<{ n: number }>(
      `select count(distinct item_id) n from stock_movements
       where type in ('issue','meal_issue','wastage') and substr(occurred_at,1,10)=?`, [d]);
    const plansToday = await get<{ n: number; servings: number }>(
      `select count(*) n, coalesce(sum(expected_people),0) servings from meal_plans where meal_date=?`, [d]);
    const mealsToday = await get<{ n: number; servings: number }>(
      `select count(*) n, coalesce(sum(coalesce(actual_servings,planned_servings)),0) servings
       from meals where meal_date=?`, [d]);
    const completedToday = await get<{ n: number }>(
      `select count(*) n from meals where meal_date=? and status='completed'`, [d]);
    const reminders = await get<{ n: number }>(
      `select count(*) n from notes where reminder_at is not null and done=0 and reminder_at>=?`,
      [new Date().toISOString()]);
    return {
      total: Number(total?.n ?? 0), inStock: Number(inStock?.n ?? 0),
      low: Number(low?.n ?? 0), out: Number(out?.n ?? 0),
      recvToday: Number(recvToday?.n ?? 0), usedToday: Number(usedToday?.n ?? 0),
      plansToday: Number(plansToday?.n ?? 0), planServings: Number(plansToday?.servings ?? 0),
      mealsToday: Number(mealsToday?.n ?? 0), mealServings: Number(mealsToday?.servings ?? 0),
      completedToday: Number(completedToday?.n ?? 0),
      pendingReminders: Number(reminders?.n ?? 0),
    };
  }, []);

  const todaysPlans = useQuery<any[]>(() =>
    all(`select mp.*, (select group_concat(coalesce(r.name,d.custom_name), ' • ')
          from meal_plan_dishes d left join recipes r on r.id=d.recipe_id
          where d.plan_id=mp.id) as dishes
        from meal_plans mp where mp.meal_date=? order by mp.meal_type`, [d]), []);

  const lowItems = useQuery<any[]>(() =>
    all(`select i.*, u.code as unit_code,
           (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) as qty
         from items i left join units u on u.id=i.unit_id
         where i.is_active=1 and i.min_stock>0
           and (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) <= i.min_stock
           and (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) > 0
         order by qty asc limit 8`), []);

  const outItems = useQuery<any[]>(() =>
    all(`select i.*, u.code as unit_code,
           (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) as qty
         from items i left join units u on u.id=i.unit_id
         where i.is_active=1
           and (select coalesce(sum(sb.qty),0) from stock_balances sb where sb.item_id=i.id) <= 0
           and exists(select 1 from stock_movements m where m.item_id=i.id)
         order by i.name limit 8`), []);

  const recentMoves = useQuery<any[]>(() =>
    all(`select m.*, i.name as item_name, i.name_ur as item_name_ur, u.code as unit_code,
           w.name as warehouse_name
         from stock_movements m
         join items i on i.id=m.item_id
         left join units u on u.id=i.unit_id
         left join warehouses w on w.id=m.warehouse_id
         order by m.occurred_at desc, m.rowid desc limit 12`), []);

  const pinnedNotes = useQuery<any[]>(() =>
    all(`select * from notes where pinned=1 and done=0 order by created_at desc limit 5`), []);

  const reminders = useQuery<any[]>(() =>
    all(`select * from notes where reminder_at is not null and done=0
         and reminder_at >= ? order by reminder_at limit 6`,
      [new Date(Date.now() - 86400000).toISOString()]), []);

  const s = stats.data;
  const actions = [
    { icon: 'download-outline' as const, label: t('receiveStock'), screen: 'ReceiptForm', color: colors.primary },
    { icon: 'arrow-up-outline' as const, label: t('useStock'), screen: 'IssueForm', color: colors.blue },
    { icon: 'restaurant-outline' as const, label: t('planMeal'), screen: 'MealsTab', color: colors.orange },
    { icon: 'create-outline' as const, label: t('addNote'), screen: 'NotesTab', color: colors.primaryDark },
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ paddingBottom: 30 }}>
      <View style={hs.top}>
        <View style={{ flex: 1 }}>
          <Text style={hs.appName}>Mess Stock Manager</Text>
          <Text style={hs.greet}>{greeting()}</Text>
          <Muted style={{ color: 'rgba(255,255,255,0.75)' }}>{todayLabel()}</Muted>
        </View>
        <TouchableOpacity style={hs.gear} onPress={() => nav.navigate('Settings')}>
          <Ionicons name="settings" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Ration overview */}
      <View style={hs.body}>
        <Card style={{ alignItems: 'center', paddingVertical: 18 }}>
          <Text style={hs.ovTitle}>{t('rationOverview')}</Text>
          {stats.loading ? <Loading /> : (
            <>
              <Text style={hs.bigNum}>{s?.inStock ?? 0}<Text style={hs.bigDen}> / {s?.total ?? 0}</Text></Text>
              <Text style={hs.ovSub}>{t('availableRations')}</Text>
              <View style={hs.ovRow}>
                <View style={hs.ovCell}>
                  <Text style={[hs.ovNum, { color: colors.primary }]}>{s?.recvToday ?? 0}</Text>
                  <Text style={hs.ovLbl}>{t('receivedToday')}</Text>
                </View>
                <View style={hs.ovCell}>
                  <Text style={[hs.ovNum, { color: colors.blue }]}>{s?.usedToday ?? 0}</Text>
                  <Text style={hs.ovLbl}>{t('usedToday')}</Text>
                </View>
                <View style={hs.ovCell}>
                  <Text style={[hs.ovNum, { color: colors.orange }]}>{s?.low ?? 0}</Text>
                  <Text style={hs.ovLbl}>{t('lowStock')}</Text>
                </View>
              </View>
            </>
          )}
        </Card>

        {/* Quick actions */}
        <SectionTitle>{t('quickActions')}</SectionTitle>
        <View style={hs.qaRow}>
          {actions.map(a => (
            <TouchableOpacity key={a.label} style={hs.qa}
              onPress={() => a.screen === 'MealsTab' ? nav.navigate('MealsTab') : nav.navigate(a.screen)}>
              <View style={[hs.qaIcon, { backgroundColor: a.color + '18' }]}>
                <Ionicons name={a.icon} size={26} color={a.color} />
              </View>
              <Text style={hs.qaLabel}>{a.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Today's menu */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <SectionTitle style={{ marginTop: 4, marginBottom: 4 }}>{t('todaysMenu')}</SectionTitle>
          <TouchableOpacity onPress={() => nav.navigate('Main', { screen: 'MealsTab' })}>
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>{t('viewAll')}</Text>
          </TouchableOpacity>
        </View>
        <Card>
          {(todaysPlans.data ?? []).length ? (todaysPlans.data ?? []).map((p: any) => (
            <Row key={p.id} style={{ justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.text, textTransform: 'capitalize' }}>
                  {p.meal_type} — {p.dishes ?? p.notes ?? 'Meal'}
                </Text>
                <Muted>{p.expected_people ? `${p.expected_people} ${t('servings')}` : ''} {p.status ? `· ${p.status}` : ''}</Muted>
              </View>
              {p.status !== 'completed' && p.status !== 'cooking' ? (
                <TouchableOpacity 
                  onPress={() => prepareMeal(p.id, p.meal_type, p.dishes ?? 'Meal')}
                  disabled={preparing === p.id}
                  style={{ marginLeft: 8, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.primary, borderRadius: 8 }}>
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>
                    {preparing === p.id ? '...' : 'Prepare'}
                  </Text>
                </TouchableOpacity>
              ) : (
                <Badge text={(p.status ?? 'planned').toUpperCase()}
                  color={p.status === 'completed' ? '#fff' : p.status === 'cooking' ? '#fff' : colors.primaryDark}
                  bg={p.status === 'completed' ? colors.primary : p.status === 'cooking' ? colors.orange : colors.primaryLight} />
              )}
            </Row>
          )) : <Empty text={`No meals planned for ${d}`} />}
        </Card>

        {/* Low stock */}
        <SectionTitle>{t('lowStockAlerts')} · {(outItems.data?.length ?? 0) + (lowItems.data?.length ?? 0)}</SectionTitle>
        <Card>
          {(outItems.data ?? []).map((i: any) => (
            <PressRow key={i.id} style={{ justifyContent: 'space-between', paddingVertical: 6 }} onPress={() => nav.navigate('StockTab')}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{i.name}</Text>
                <Muted>{i.category_name ?? ''}</Muted>
              </View>
              <Badge text={t('outOfStock')} color="#fff" bg={colors.red} />
            </PressRow>
          ))}
          {(lowItems.data ?? []).map((i: any) => (
            <PressRow key={i.id} style={{ justifyContent: 'space-between', paddingVertical: 6 }} onPress={() => nav.navigate('StockTab')}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: colors.text }}>{i.name}</Text>
                <Muted>{fmtQty(i.qty)} {i.unit_code ?? ''} · min {fmtQty(i.min_stock)}</Muted>
              </View>
              <Badge text={t('lowStock')} color={colors.orange} bg={colors.orangeBg} />
            </PressRow>
          ))}
          {!(outItems.data ?? []).length && !(lowItems.data ?? []).length && <Empty text="All stock levels OK" />}
        </Card>

        {/* Recent activity */}
        <SectionTitle>{t('recentActivity')}</SectionTitle>
        <Card>
          {(recentMoves.data ?? []).map((m: any) => {
            const delta = num(m.qty);
            const inbound = delta > 0;
            return (
              <Row key={m.id} style={{ justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', fontSize: 13, color: colors.text }}>
                    {inbound ? '+' : '−'}{fmtQty(Math.abs(delta))} {m.unit_code ?? ''} {m.item_name}
                  </Text>
                  <Muted>{m.type.replace(/_/g, ' ')} · {fmtDateTime(m.occurred_at)}{m.warehouse_name ? ` · ${m.warehouse_name}` : ''}</Muted>
                </View>
              </Row>
            );
          })}
          {!(recentMoves.data ?? []).length && <Empty text={t('empty')} />}
        </Card>

        {/* Important notes */}
        {(pinnedNotes.data ?? []).length > 0 && (
          <>
            <SectionTitle>{t('importantNotes')}</SectionTitle>
            <Card>
              {(pinnedNotes.data ?? []).map((n: any) => (
                <Row key={n.id} style={{ paddingVertical: 6 }}>
                  <Ionicons name="pin" size={16} color={colors.orange} style={{ marginRight: 8 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: colors.text }}>{n.title}</Text>
                    {n.body ? <Muted numberOfLines={1}>{n.body}</Muted> : null}
                  </View>
                </Row>
              ))}
            </Card>
          </>
        )}

        {/* Reminders */}
        {(reminders.data ?? []).length > 0 && (
          <>
            <SectionTitle>{t('reminders')} ({s?.pendingReminders ?? 0})</SectionTitle>
            <Card>
              {(reminders.data ?? []).map((n: any) => (
                <Row key={n.id} style={{ paddingVertical: 6 }}>
                  <Ionicons name="alarm-outline" size={18} color={colors.blue} style={{ marginRight: 8 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: colors.text }}>{n.title}</Text>
                    <Muted>{fmtDateTime(n.reminder_at)}</Muted>
                  </View>
                </Row>
              ))}
            </Card>
          </>
        )}
      </View>
    </ScrollView>
  );
}

function PressRow({ children, style, onPress }: { children: React.ReactNode; style?: any; onPress?: () => void }) {
  return <TouchableOpacity style={[{ flexDirection: 'row', alignItems: 'center' }, style]} onPress={onPress}>{children}</TouchableOpacity>;
}

const hs = StyleSheet.create({
  top: { backgroundColor: colors.primaryDark, paddingHorizontal: 18, paddingTop: 34, paddingBottom: 56,
    flexDirection: 'row', alignItems: 'center', borderBottomLeftRadius: 24, borderBottomRightRadius: 24 },
  appName: { color: '#fff', fontSize: 13, fontWeight: '700', letterSpacing: 0.6, opacity: 0.85 },
  greet: { color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 2 },
  gear: { width: 42, height: 42, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center', justifyContent: 'center' },
  body: { marginTop: -34, paddingHorizontal: 14 },
  ovTitle: { fontSize: 14, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  bigNum: { fontSize: 44, fontWeight: '800', color: colors.primaryDark, marginTop: 4 },
  bigDen: { fontSize: 22, fontWeight: '600', color: colors.muted },
  ovSub: { fontSize: 13, color: colors.muted, marginTop: -4, marginBottom: 10 },
  ovRow: { flexDirection: 'row', marginTop: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, width: '100%' },
  ovCell: { flex: 1, alignItems: 'center' },
  ovNum: { fontSize: 20, fontWeight: '800' },
  ovLbl: { fontSize: 11, color: colors.muted, marginTop: 2 },
  qaRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  qa: { flex: 1, alignItems: 'center', marginHorizontal: 4 },
  qaIcon: { width: 58, height: 58, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  qaLabel: { fontSize: 11, fontWeight: '700', color: colors.text, textAlign: 'center' },
});
