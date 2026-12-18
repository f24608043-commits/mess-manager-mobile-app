import React, { useState } from 'react';
import { View, Text, StyleSheet, Share, ScrollView } from 'react-native';
import * as Sharing from 'expo-sharing';
import { useQuery } from '../hooks';
import { all } from '../db';
import { useLang } from '../i18n';
import { colors, qty as fmtQty, today, addDays } from '../theme';
import { Screen, Card, Row, SectionTitle, Chip, Empty, Loading, Btn, Field, AppHeader } from '../components';

// Quantity-based reports. No monetary data anywhere.
const REPORTS = [
  ['inventory', 'Current Inventory'],
  ['register', 'Daily Ration Register'],
  ['incoming', 'Incoming Stock'],
  ['consumption', 'Consumption'],
  ['meals', 'Meal History'],
  ['ingredients', 'Ingredient Consumption'],
  ['donations', 'Donation Report'],
  ['wastage', 'Wastage Report'],
  ['adjustments', 'Stock Adjustments'],
  ['lowstock', 'Low-Stock Report'],
  ['menu', 'Weekly Menu'],
  ['summary', 'Monthly Summary'],
] as const;

export function ReportsScreen() {
  const { t } = useLang();
  const [rep, setRep] = useState<string>('inventory');
  const [month, setMonth] = useState(today().slice(0, 7)); // YYYY-MM
  const [date, setDate] = useState(today());

  const monthStart = `${month}-01`;
  const monthEnd = addDays(`${month}-28`, 6).slice(0, 7) === month ? `${month}-31` : addDays(`${month}-28`, 6);

  const data = useQuery<any[]>(async () => {
    switch (rep) {
      case 'inventory':
        return all(`select i.name, i.name_ur, c.name as category, u.code as unit,
              coalesce(sum(sb.qty),0) as qty, i.min_stock, i.preferred_stock
            from items i
            left join categories c on c.id=i.category_id
            left join units u on u.id=i.unit_id
            left join stock_balances sb on sb.item_id=i.id
            where i.is_active=1 group by i.id order by i.name`);
      case 'register': {
        const d = date;
        const rows = await all<any>(
          `select i.name, u.code as unit,
             coalesce((select sum(case when m.type in ('receive','opening','return','meal_return','transfer_in')
                  then m.qty else 0 end) from stock_movements m
                  where m.item_id=i.id and substr(m.occurred_at,1,10)<?),0) as opening,
             coalesce((select sum(m.qty) from stock_movements m
                  where m.item_id=i.id and m.type='receive' and substr(m.occurred_at,1,10)=?),0) as received,
             coalesce((select sum(-m.qty) from stock_movements m
                  where m.item_id=i.id and m.qty<0 and m.type!='adjustment'
                    and substr(m.occurred_at,1,10)=?),0) as used,
             coalesce((select sum(sb.qty) from stock_balances sb where sb.item_id=i.id),0) as closing
            from items i left join units u on u.id=i.unit_id
            where i.is_active=1 and exists(select 1 from stock_movements m2 where m2.item_id=i.id)
            order by i.name`, [d, d, d]);
        return rows;
      }
      case 'incoming':
        return all(`select r.received_at, r.received_from, r.receipt_type, i.name as item, ri.qty, u.code as unit
            from receipts r join receipt_items ri on ri.receipt_id=r.id
            join items i on i.id=ri.item_id left join units u on u.id=i.unit_id
            where substr(r.received_at,1,7)=? order by r.received_at desc limit 500`, [month]);
      case 'consumption':
        return all(`select m.occurred_at, m.type, i.name as item, abs(m.qty) as qty, u.code as unit, m.note
            from stock_movements m join items i on i.id=m.item_id
            left join units u on u.id=i.unit_id
            where m.qty<0 and m.type!='adjustment' and substr(m.occurred_at,1,7)=?
            order by m.occurred_at desc limit 500`, [month]);
      case 'meals':
        return all(`select meal_date, meal_type, name, planned_servings, actual_servings, status, cook_name
            from meals where substr(meal_date,1,7)=? order by meal_date desc, meal_type limit 300`, [month]);
      case 'ingredients':
        return all(`select me.meal_date, me.name as meal, i.name as item, mc.qty, u.code as unit
            from meal_consumptions mc join meals me on me.id=mc.meal_id
            join items i on i.id=mc.item_id left join units u on u.id=i.unit_id
            where substr(me.meal_date,1,7)=? order by me.meal_date desc limit 500`, [month]);
      case 'donations':
        return all(`select r.received_at, r.received_from, i.name as item, ri.qty, u.code as unit
            from receipts r join receipt_items ri on ri.receipt_id=r.id
            join items i on i.id=ri.item_id left join units u on u.id=i.unit_id
            where r.receipt_type='donation' and substr(r.received_at,1,7)=?
            order by r.received_at desc limit 300`, [month]);
      case 'wastage':
        return all(`select w.wastage_date, i.name as item, w.qty, u.code as unit, w.reason
            from wastage w join items i on i.id=w.item_id
            left join units u on u.id=i.unit_id
            where substr(w.wastage_date,1,7)=? order by w.wastage_date desc limit 300`, [month]);
      case 'adjustments':
        return all(`select a.created_at, i.name as item, a.system_qty, a.actual_qty, a.difference, a.reason
            from stock_adjustments a join items i on i.id=a.item_id
            where substr(a.created_at,1,7)=? order by a.created_at desc limit 300`, [month]);
      case 'lowstock':
        return all(`select i.name, i.name_ur, u.code as unit,
              coalesce(sum(sb.qty),0) as qty, i.min_stock, i.preferred_stock
            from items i left join units u on u.id=i.unit_id
            left join stock_balances sb on sb.item_id=i.id
            where i.is_active=1
              and coalesce(sum(sb.qty),0) <= coalesce(nullif(i.preferred_stock,0), i.min_stock, 0)
            group by i.id order by qty asc`);
      case 'menu': {
        const start = addDays(date, -((new Date(date + 'T00:00:00').getDay() + 6) % 7));
        return all(`select mp.meal_date, mp.meal_type, mp.expected_people, mp.status,
              group_concat(coalesce(r.name, d.custom_name), ' • ') as dishes
            from meal_plans mp
            left join meal_plan_dishes d on d.plan_id=mp.id
            left join recipes r on r.id=d.recipe_id
            where mp.meal_date>=? and mp.meal_date<=?
            group by mp.id order by mp.meal_date, mp.meal_type`, [start, addDays(start, 6)]);
      }
      case 'summary':
        return all(`select substr(m.occurred_at,1,10) as day, m.type,
              count(distinct m.item_id) as items, sum(abs(m.qty)) as qty
            from stock_movements m where substr(m.occurred_at,1,7)=?
            group by day, m.type order by day desc`, [month]);
      default:
        return [];
    }
  }, [rep, month, date]);

  const headers: Record<string, string[]> = {
    inventory: ['Item', 'Category', 'Qty', 'Unit', 'Min', 'Target'],
    register: ['Item', 'Unit', 'Opening', 'Received', 'Used', 'Closing'],
    incoming: ['Date', 'From', 'Type', 'Item', 'Qty', 'Unit'],
    consumption: ['Date', 'Type', 'Item', 'Qty', 'Unit', 'Note'],
    meals: ['Date', 'Type', 'Meal', 'Planned', 'Served', 'Status', 'Cook'],
    ingredients: ['Date', 'Meal', 'Item', 'Qty', 'Unit'],
    donations: ['Date', 'From', 'Item', 'Qty', 'Unit'],
    wastage: ['Date', 'Item', 'Qty', 'Unit', 'Reason'],
    adjustments: ['Date', 'Item', 'System', 'Actual', 'Diff', 'Reason'],
    lowstock: ['Item', 'Unit', 'Qty', 'Min', 'Target'],
    menu: ['Date', 'Type', 'People', 'Status', 'Dishes'],
    summary: ['Day', 'Type', 'Items', 'Qty'],
  };

  const rowsToCsv = (): string => {
    const rows = data.data ?? [];
    if (!rows.length) return '';
    const cols = Object.keys(rows[0]);
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    return [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
  };

  const exportCsv = async () => {
    const csv = rowsToCsv();
    if (!csv) return;
    const name = `mess-report-${rep}-${month}.csv`;
    try {
      const FileSystem = require('expo-file-system/legacy');
      const path = `${FileSystem.cacheDirectory}${name}`;
      await FileSystem.writeAsStringAsync(path, csv);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'text/csv', dialogTitle: name });
      }
    } catch {
      await Share.share({ message: csv });
    }
  };

  const needsMonth = rep !== 'inventory' && rep !== 'register' && rep !== 'menu' && rep !== 'lowstock';
  const needsDate = rep === 'register' || rep === 'menu';

  return (
    <Screen>
      <AppHeader title={t('reports')} onBack />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
        <View style={{ flexDirection: 'row' }}>
          {REPORTS.map(([k, l]) => (
            <Chip key={k} label={l} active={rep === k} color={colors.primaryDark}
              onPress={() => setRep(k)} />
          ))}
        </View>
      </ScrollView>
      <Card>
        {needsMonth && (
          <Field label="Month (YYYY-MM)" value={month} onChange={setMonth} placeholder="2026-12" />
        )}
        {needsDate && (
          <Field label="Date (YYYY-MM-DD)" value={date} onChange={setDate} placeholder={today()} />
        )}
        <Btn small outline label={`Export CSV (${(data.data ?? []).length} rows)`} icon="download-outline"
          color={colors.primaryDark} onPress={exportCsv} />
      </Card>

      {data.loading ? <Loading /> : (
        <Card>
          {(data.data ?? []).length ? (
            <ScrollView horizontal>
              <View>
                <Row style={{ borderBottomWidth: 2, borderBottomColor: colors.border, paddingVertical: 6 }}>
                  {(headers[rep] ?? []).map((h, i) => (
                    <Text key={i} style={[rs.th, { minWidth: 90 }]}>{h}</Text>
                  ))}
                </Row>
                {(data.data ?? []).slice(0, 300).map((r: any, ri: number) => (
                  <Row key={ri} style={{ borderBottomWidth: 1, borderBottomColor: colors.border, paddingVertical: 6 }}>
                    {Object.values(r).slice(0, (headers[rep] ?? []).length).map((v: any, ci: number) => (
                      <Text key={ci} style={[rs.td, { minWidth: 90 }]} numberOfLines={1}>
                        {v == null ? '—' : typeof v === 'number' ? fmtQty(v) : String(v).slice(0, 24)}
                      </Text>
                    ))}
                  </Row>
                ))}
              </View>
            </ScrollView>
          ) : <Empty text="No data for this period" />}
        </Card>
      )}
    </Screen>
  );
}

const rs = StyleSheet.create({
  th: { fontWeight: '800', fontSize: 11, color: colors.primaryDark, marginRight: 8 },
  td: { fontSize: 12, color: colors.text, marginRight: 8 },
});
