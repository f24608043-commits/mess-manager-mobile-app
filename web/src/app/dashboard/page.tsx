"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Wallet, CalendarDays, Package, AlertTriangle, Users, Banknote,
  PackagePlus, ChefHat, PackageMinus, PlusCircle, ArrowRight,
} from "lucide-react";
import { api, isOnline } from "@/lib/api";
import { db, itemsWithStock } from "@/lib/db";
import { money, fmtDate, titleCase, today } from "@/lib/format";
import type { DashboardData, Meal } from "@/lib/types";
import { Card, CardHeader, StatCard, Badge, Button, EmptyState, StockBadge } from "@/components/ui";

function periodRange(period: string) {
  const now = new Date();
  const to = today();
  let from: Date;
  if (period === "weekly") from = new Date(now.getTime() - 6 * 86400000);
  else if (period === "monthly") from = new Date(now.getFullYear(), now.getMonth(), 1);
  else from = now;
  return { from: from.toISOString().slice(0, 10), to };
}

async function localDashboard(period: string): Promise<DashboardData> {
  const { from, to } = periodRange(period);
  const [items, meals, expenses, purchases, payments, alerts] = await Promise.all([
    itemsWithStock(),
    db.meals.toArray(),
    db.expenses.toArray(),
    db.purchases.toArray(),
    db.supplier_payments.toArray(),
    Promise.resolve(null),
  ]);
  const inRange = (d?: string) => !!d && d >= from && d <= to;
  const periodMeals = meals.filter(
    (m) => m.status === "completed" && inRange(m.meal_date)
  );
  const mealCost = periodMeals.reduce((s, m) => s + Number(m.total_cost ?? 0), 0);
  const servings = periodMeals.reduce(
    (s, m) => s + Number(m.actual_servings ?? m.planned_servings ?? 0), 0
  );
  const expensesTotal = expenses
    .filter((e) => inRange(e.expense_date))
    .reduce((s, e) => s + Number(e.amount ?? 0), 0);
  const purchasesTotal = purchases
    .filter((p) => p.status !== "cancelled" && inRange(p.purchase_date))
    .reduce((s, p) => s + Number(p.total ?? 0), 0);
  const pending = purchases
    .filter((p) => p.status === "unpaid" || p.status === "partial")
    .reduce((s, p) => s + (Number(p.total) - Number(p.amount_paid)), 0);
  const todayMeals = meals
    .filter((m) => m.meal_date === today())
    .sort((a, b) => a.meal_type.localeCompare(b.meal_type));
  const servedToday = meals
    .filter((m) => m.meal_date === today() && m.status === "completed")
    .reduce((s, m) => s + Number(m.actual_servings ?? m.planned_servings ?? 0), 0);
  const lowItems = items
    .filter((i) => Number(i.qty ?? 0) <= Number(i.min_stock ?? 0))
    .slice(0, 5)
    .map((i) => ({
      id: i.id, name: i.name, name_ur: i.name_ur,
      min_stock: Number(i.min_stock ?? 0), unit_code: i.unit_code,
      qty: Number(i.qty ?? 0),
    }));
  void payments; void alerts;
  return {
    period, from, to,
    stock_value: items.reduce((s, i) => s + Number(i.stock_value ?? 0), 0),
    item_count: items.length,
    low_stock_count: items.filter((i) => Number(i.qty ?? 0) <= Number(i.min_stock ?? 0)).length,
    meal_cost_period: mealCost,
    servings_period: servings,
    expenses_period: expensesTotal,
    purchases_period: purchasesTotal,
    pending_payments: pending,
    people_served_today: servedToday,
    todays_meals: todayMeals as Meal[],
    stock_alerts: lowItems,
  };
}

export default function DashboardPage() {
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("daily");
  const [data, setData] = useState<DashboardData | null>(null);
  const [source, setSource] = useState<"server" | "local">("local");
  const lowCount = useLiveQuery(
    async () => (await itemsWithStock()).filter((i) => Number(i.qty ?? 0) <= Number(i.min_stock ?? 0)).length,
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (isOnline()) {
        try {
          const d = await api<DashboardData>(`/api/dashboard?period=${period}`);
          if (!cancelled) { setData(d); setSource("server"); }
          return;
        } catch { /* fall through to local */ }
      }
      const d = await localDashboard(period);
      if (!cancelled) { setData(d); setSource("local"); }
    })();
    return () => { cancelled = true; };
  }, [period]);

  const quickActions = [
    { href: "/purchases/new", label: "Receive Stock", icon: PackagePlus, cls: "bg-emerald-700 text-white" },
    { href: "/meals?tab=prepare", label: "Cook Meal", icon: ChefHat, cls: "bg-emerald-600 text-white" },
    { href: "/issues", label: "Issue Stock", icon: PackageMinus, cls: "bg-white border border-emerald-900/15 text-emerald-900" },
    { href: "/expenses?new=1", label: "Add Expense", icon: PlusCircle, cls: "bg-white border border-emerald-900/15 text-emerald-900" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Dashboard</h1>
          <p className="text-sm text-emerald-900/50">
            {fmtDate(data?.from ?? today())} — {fmtDate(data?.to ?? today())}
            {source === "local" && (
              <span className="ml-2 text-xs font-semibold text-amber-600">(offline data)</span>
            )}
          </p>
        </div>
        <div className="flex rounded-xl bg-white border border-emerald-900/10 p-1">
          {(["daily", "weekly", "monthly"] as const).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className={`px-4 py-1.5 rounded-lg text-sm font-semibold capitalize transition-colors ${
                period === p ? "bg-emerald-700 text-white" : "text-emerald-900/60 hover:text-emerald-900"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard label="Stock Value" value={money(data?.stock_value)} icon={<Wallet size={20} />} tone="green" />
        <StatCard label="Meal Cost" value={money(data?.meal_cost_period)} icon={<CalendarDays size={20} />} tone="blue" />
        <StatCard label="Expenses + Purchases" value={money((data?.expenses_period ?? 0) + (data?.purchases_period ?? 0))} icon={<Banknote size={20} />} tone="amber" />
        <StatCard label="Items" value={data?.item_count ?? "—"} icon={<Package size={20} />} tone="green" />
        <StatCard label="Low Stock" value={lowCount ?? data?.low_stock_count ?? "—"} icon={<AlertTriangle size={20} />} tone={(lowCount ?? data?.low_stock_count ?? 0) > 0 ? "orange" : "green"} />
        <StatCard label="Served Today" value={data?.people_served_today ?? "—"} icon={<Users size={20} />} tone="blue" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {quickActions.map((a) => (
          <Link
            key={a.href}
            href={a.href}
            className={`flex items-center gap-3 rounded-2xl px-4 py-4 font-semibold text-sm shadow-sm hover:opacity-90 transition-opacity ${a.cls}`}
          >
            <a.icon size={20} />
            {a.label}
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Today's Meals"
            action={<Link href="/meals" className="text-sm font-semibold text-emerald-700 flex items-center gap-1">All meals <ArrowRight size={14} /></Link>}
          />
          <div className="px-5 pb-5">
            {!data?.todays_meals?.length ? (
              <EmptyState title="No meals today" hint="Plan or prepare a meal to see it here." />
            ) : (
              <div className="space-y-2">
                {data.todays_meals.map((m) => (
                  <Link
                    key={m.id}
                    href="/meals"
                    className="flex items-center justify-between rounded-xl border border-emerald-950/5 px-4 py-3 hover:bg-emerald-50/50"
                  >
                    <div>
                      <div className="font-semibold text-emerald-950 text-sm">{m.name}</div>
                      <div className="text-xs text-emerald-900/50">
                        {titleCase(m.meal_type)} · {m.planned_servings ?? "—"} planned · {m.cook_name ?? ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-semibold text-emerald-900">{money(m.total_cost)}</span>
                      <Badge color={m.status === "completed" ? "green" : m.status === "preparing" ? "amber" : "gray"}>
                        {titleCase(m.status)}
                      </Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Stock Alerts"
            subtitle="Items at or below minimum stock"
            action={<Link href="/stock" className="text-sm font-semibold text-emerald-700 flex items-center gap-1">View stock <ArrowRight size={14} /></Link>}
          />
          <div className="px-5 pb-5">
            {!data?.stock_alerts?.length ? (
              <EmptyState title="All stocked up" hint="No items are below their minimum stock level." />
            ) : (
              <div className="space-y-2">
                {data.stock_alerts.map((i) => (
                  <Link
                    key={i.id}
                    href={`/stock/${i.id}`}
                    className="flex items-center justify-between rounded-xl border border-emerald-950/5 px-4 py-3 hover:bg-emerald-50/50"
                  >
                    <div>
                      <div className="font-semibold text-emerald-950 text-sm">{i.name}</div>
                      {i.name_ur && <div className="text-xs text-emerald-900/40">{i.name_ur}</div>}
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-emerald-950">
                        {i.qty} <span className="text-xs font-normal text-emerald-900/50">{i.unit_code ?? ""}</span>
                      </div>
                      <div className="text-xs text-emerald-900/50">min {i.min_stock}</div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* pending payments strip */}
      {(data?.pending_payments ?? 0) > 0 && (
        <Card className="p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-50 text-amber-600"><Banknote size={20} /></div>
            <div>
              <div className="font-semibold text-emerald-950 text-sm">Pending supplier payments</div>
              <div className="text-xs text-emerald-900/50">Outstanding balance on purchases</div>
            </div>
          </div>
          <div className="font-bold text-emerald-950">{money(data?.pending_payments)}</div>
        </Card>
      )}
    </div>
  );
}
