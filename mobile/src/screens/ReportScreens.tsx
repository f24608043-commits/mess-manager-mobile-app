import React, { useState } from 'react';
import { View, Text } from 'react-native';
import { useQuery } from '../hooks';
import { api } from '../api';
import { colors, money, num, fmtDate, today, monthKey } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, ListRow, Empty, Loading, Field, Chip } from '../components';
import { useSync } from '../sync';

// Generic report viewer: fetches JSON from a REST endpoint (online only),
// renders rows as simple tables. Falls back to a friendly offline message.
function ReportView({ path, title, sub, params = {} }: { path: string; title: string; sub?: string; params?: Record<string, string> }) {
  const sync = useSync();
  const [month, setMonth] = useState(monthKey());
  const query = { ...params };
  if (params.month) query.month = month;
  if (params.from && params.from === 'TODAY') query.from = today();

  const res = useQuery<any>(async () => {
    if (!sync.online) return { __offline: true };
    const qs = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    try { return await api.get(`${path}${qs ? '?' + qs : ''}`); }
    catch (e: any) { return { __error: e?.message ?? 'failed' }; }
  }, [sync.online, month, JSON.stringify(query)]);

  const data = res.data as any;
  if (res.loading) return <Screen><Loading /></Screen>;
  if (!sync.online || data?.__offline) {
    return <Screen><Card><Muted>Reports need an internet connection. Your stock data is safe offline — reports will load when you reconnect.</Muted></Card></Screen>;
  }
  if (data?.__error) {
    return <Screen><Card><Muted style={{ color: colors.red }}>Could not load report: {data.__error}</Muted></Card></Screen>;
  }

  // normalize: accept arrays or {rows|data|items|result} wrappers
  let rows: any[] = [];
  let meta: any = null;
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === 'object') {
    const key = ['rows', 'data', 'items', 'results', 'expenses', 'purchases', 'balances', 'register', 'meals', 'summary'].find(k => Array.isArray(data[k]));
    if (key) rows = data[key];
    meta = Object.fromEntries(Object.entries(data).filter(([, v]) => !Array.isArray(v)));
  }

  return (
    <Screen>
      <Title>{title}</Title>
      {sub ? <Muted>{sub}</Muted> : null}
      {params.month && (
        <Field label="Month (YYYY-MM)" value={month} onChange={setMonth} placeholder={monthKey()} />
      )}
      {/* summary cards for scalar meta */}
      {meta && Object.keys(meta).length > 0 && (
        <Card>
          {Object.entries(meta).slice(0, 12).map(([k, v]) => (
            <Row key={k} style={{ justifyContent: 'space-between', paddingVertical: 4 }}>
              <Muted>{k.replace(/_/g, ' ')}</Muted>
              <Text style={{ fontWeight: '700', color: colors.text }}>
                {typeof v === 'number' ? (k.toLowerCase().includes('cost') || k.toLowerCase().includes('amount') || k.toLowerCase().includes('total') || k.toLowerCase().includes('value') || k.toLowerCase().includes('spend') ? money(v) : String(v)) : String(v)}
              </Text>
            </Row>
          ))}
        </Card>
      )}
      <Card>
        {rows.length ? rows.slice(0, 300).map((r: any, i: number) => (
          <Row key={r.id ?? i} style={{ justifyContent: 'space-between', paddingVertical: 7, borderBottomWidth: i < rows.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', fontSize: 13, color: colors.text }} numberOfLines={1}>
                {r.name ?? r.item_name ?? r.description ?? r.invoice_no ?? r.title ?? r.supplier_name ?? r.category_name ?? `#${i + 1}`}
              </Text>
              <Text style={{ fontSize: 12, color: colors.muted }} numberOfLines={1}>
                {[r.date ?? r.expense_date ?? r.purchase_date ?? r.created_at, r.qty, r.unit_code, r.reason, r.status].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Text style={{ fontWeight: '800', color: colors.primaryDark }}>
              {r.total != null ? money(r.total) : r.amount != null ? money(r.amount) : r.cost != null ? money(r.cost) : r.value != null ? money(r.value) : r.qty != null ? `${num(r.qty)}` : ''}
            </Text>
          </Row>
        )) : <Empty text="No data for this period" />}
      </Card>
    </Screen>
  );
}

export function ReportsHubScreen({ navigation }: any) {
  const reports = [
    { name: 'Daily Register', sub: 'Today\'s stock movements & meals', path: '/reports/daily-register', params: { date: today() } },
    { name: 'Meal Analytics', sub: 'Cost & servings per meal this month', path: '/reports/meal-analytics', params: { month: 'MONTH' } },
    { name: 'Expenses Report', sub: 'Spending by category', path: '/reports/expenses', params: { month: 'MONTH' } },
    { name: 'Purchases Report', sub: 'Purchase history', path: '/reports/purchases', params: {} },
    { name: 'Supplier Balances', sub: 'Who we owe money to', path: '/reports/supplier-balances', params: {} },
    { name: 'Wastage Report', sub: 'Food thrown away', path: '/reports/wastage', params: {} },
    { name: 'Stock Valuation', sub: 'Total stock worth', path: '/stock/valuation', params: {} },
    { name: 'Shopping List', sub: 'Suggested purchases', path: '/stock/shopping-list', params: {} },
  ];
  return (
    <Screen>
      <Title>Reports</Title>
      <Muted>Requires internet connection</Muted>
      {reports.map(r => (
        <ListRow key={r.name} icon="bar-chart-outline" iconColor={colors.primary}
          title={r.name} sub={r.sub}
          onPress={() => navigation.navigate('ReportView', {
            path: r.path,
            title: r.name,
            params: r.params.month === 'MONTH' ? { month: monthKey() } : r.params,
            needsMonth: r.params.month === 'MONTH',
          })} />
      ))}
    </Screen>
  );
}

export function ReportViewScreen({ route }: any) {
  const { path, title, sub, params, needsMonth } = route.params;
  const p: Record<string, string> = { ...(params ?? {}) };
  if (needsMonth) p.month = monthKey();
  return <ReportView path={path} title={title} sub={sub} params={p} />;
}
