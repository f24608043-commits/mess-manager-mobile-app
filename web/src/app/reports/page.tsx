"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Download } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate, money, num, currentMonth, today, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, Input, Select, Table } from "@/components/ui";

type ReportKey = "register" | "meals" | "expenses" | "purchases" | "wastage" | "suppliers" | "prices";

function downloadCsv(filename: string, head: string[], rows: (string | number)[][]) {
  const csv = [head.join(","), ...rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

export default function ReportsPage() {
  const [report, setReport] = useState<ReportKey>("register");
  const [date, setDate] = useState(today());
  const [month, setMonth] = useState(currentMonth());
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [priceItem, setPriceItem] = useState("");

  const items = useLiveQuery(() => db.items.toArray(), []);
  const units = useLiveQuery(() => db.units.toArray(), []);
  const categories = useLiveQuery(() => db.categories.toArray(), []);
  const movements = useLiveQuery(() => db.stock_movements.toArray(), []);
  const meals = useLiveQuery(() => db.meals.toArray(), []);
  const expenses = useLiveQuery(() => db.expenses.toArray(), []);
  const purchases = useLiveQuery(() => db.purchases.toArray(), []);
  const purchaseItems = useLiveQuery(() => db.purchase_items.toArray(), []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), []);
  const payments = useLiveQuery(() => db.supplier_payments.toArray(), []);
  const wastage = useLiveQuery(() => db.wastage.toArray(), []);

  const iMap = useMemo(() => new Map((items ?? []).map((i) => [i.id, i])), [items]);
  const uMap = useMemo(() => new Map((units ?? []).map((u) => [u.id, u])), [units]);
  const unitOf = (itemId: string) => {
    const it = iMap.get(itemId);
    return it?.unit_id ? uMap.get(it.unit_id)?.code ?? "" : "";
  };
  const itemName = (id: string) => iMap.get(id)?.name ?? id;

  // ---------- daily register ----------
  const register = useMemo(() => {
    const day = date;
    const dayStart = `${day}T00:00:00`;
    const dayEnd = `${day}T23:59:59.999`;
    const all = new Map<string, { opening: number; received: number; issued: number; closing: number }>();
    for (const m of movements ?? []) {
      const d = String(m.occurred_at ?? "");
      const q = Number(m.qty ?? 0);
      const e = all.get(m.item_id) ?? { opening: 0, received: 0, issued: 0, closing: 0 };
      if (d < dayStart) { e.opening += q; e.closing += q; }
      else if (d <= dayEnd) {
        e.closing += q;
        if (q >= 0) e.received += q; else e.issued += -q;
      }
      all.set(m.item_id, e);
    }
    return [...all.entries()]
      .map(([itemId, v]) => ({ itemId, ...v }))
      .filter((r) => r.opening !== 0 || r.received !== 0 || r.issued !== 0 || r.closing !== 0)
      .sort((a, b) => itemName(a.itemId).localeCompare(itemName(b.itemId)));
  }, [movements, date, iMap]);

  // ---------- meal analytics ----------
  const mealStats = useMemo(() => {
    const ms = (meals ?? []).filter((m) => m.status === "completed" && String(m.meal_date).startsWith(month));
    const servings = ms.reduce((s, m) => s + Number(m.actual_servings ?? m.planned_servings ?? 0), 0);
    const cost = ms.reduce((s, m) => s + Number(m.total_cost ?? 0), 0);
    const byType = new Map<string, { cost: number; meals: number; servings: number }>();
    for (const m of ms) {
      const t = m.meal_type ?? "other";
      const e = byType.get(t) ?? { cost: 0, meals: 0, servings: 0 };
      e.cost += Number(m.total_cost ?? 0); e.meals += 1;
      e.servings += Number(m.actual_servings ?? m.planned_servings ?? 0);
      byType.set(t, e);
    }
    const top = [...ms].sort((a, b) => Number(b.total_cost) - Number(a.total_cost)).slice(0, 10);
    return { count: ms.length, servings, cost, byType: [...byType.entries()], top };
  }, [meals, month]);

  // ---------- expenses ----------
  const expStats = useMemo(() => {
    const ex = (expenses ?? []).filter((e) => String(e.expense_date).startsWith(month));
    const cMap = new Map((categories ?? []).filter((c) => c.type === "expense").map((c) => [c.id, c.name]));
    const byCat = new Map<string, { total: number; count: number }>();
    for (const e of ex) {
      const c = e.category_id ? cMap.get(e.category_id) ?? "Uncategorised" : "Uncategorised";
      const v = byCat.get(c) ?? { total: 0, count: 0 };
      v.total += Number(e.amount ?? 0); v.count += 1;
      byCat.set(c, v);
    }
    const pur = (purchases ?? []).filter((p) => p.status !== "cancelled" && String(p.purchase_date).startsWith(month));
    const mealCost = (meals ?? []).filter((m) => m.status === "completed" && String(m.meal_date).startsWith(month))
      .reduce((s, m) => s + Number(m.total_cost ?? 0), 0);
    return { byCat: [...byCat.entries()].sort((a, b) => b[1].total - a[1].total), purchaseTotal: pur.reduce((s, p) => s + Number(p.total ?? 0), 0), mealCost, expTotal: ex.reduce((s, e) => s + Number(e.amount ?? 0), 0) };
  }, [expenses, categories, purchases, meals, month]);

  // ---------- purchases ----------
  const purRows = useMemo(() => {
    let rows = (purchases ?? []).filter((p) => p.status !== "cancelled");
    if (from) rows = rows.filter((p) => String(p.purchase_date) >= from);
    if (to) rows = rows.filter((p) => String(p.purchase_date) <= to);
    const sMap = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
    return rows
      .map((p) => ({ ...p, supplier_name: p.supplier_id ? sMap.get(p.supplier_id) ?? "—" : "Walk-in", balance: Number(p.total) - Number(p.amount_paid) }))
      .sort((a, b) => String(b.purchase_date).localeCompare(String(a.purchase_date)));
  }, [purchases, suppliers, from, to]);

  // ---------- wastage ----------
  const wastageRows = useMemo(() => {
    let rows = wastage ?? [];
    if (from) rows = rows.filter((w) => String(w.wastage_date) >= from);
    if (to) rows = rows.filter((w) => String(w.wastage_date) <= to);
    return rows.map((w) => ({ ...w, item_name: itemName(w.item_id), unit: unitOf(w.item_id) }))
      .sort((a, b) => String(b.wastage_date).localeCompare(String(a.wastage_date)));
  }, [wastage, from, to, iMap, uMap]);

  // ---------- supplier balances ----------
  const supRows = useMemo(() => {
    return (suppliers ?? []).map((s) => {
      const pur = (purchases ?? []).filter((p) => p.supplier_id === s.id && p.status !== "cancelled");
      const paid = pur.reduce((x, p) => x + Number(p.amount_paid ?? 0), 0)
        + (payments ?? []).filter((p) => p.supplier_id === s.id && !p.purchase_id).reduce((x, p) => x + Number(p.amount ?? 0), 0);
      const purchased = pur.reduce((x, p) => x + Number(p.total ?? 0), 0);
      return { ...s, purchased, paid, balance: purchased - paid };
    }).sort((a, b) => b.balance - a.balance);
  }, [suppliers, purchases, payments]);

  // ---------- price history ----------
  const priceRows = useMemo(() => {
    if (!priceItem) return [];
    const pMap = new Map((purchases ?? []).map((p) => [p.id, p]));
    const sMap = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
    return (purchaseItems ?? [])
      .filter((pi) => pi.item_id === priceItem)
      .map((pi) => {
        const p = pMap.get(pi.purchase_id);
        return p && p.status !== "cancelled"
          ? { ...pi, date: p.purchase_date, invoice: p.invoice_no, supplier: p.supplier_id ? sMap.get(p.supplier_id) : "Walk-in" }
          : null;
      })
      .filter(Boolean)
      .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
  }, [purchaseItems, purchases, suppliers, priceItem]);

  const tabs: { id: ReportKey; label: string }[] = [
    { id: "register", label: "Daily Register" },
    { id: "meals", label: "Meal Analytics" },
    { id: "expenses", label: "Expenses" },
    { id: "purchases", label: "Purchases" },
    { id: "wastage", label: "Wastage" },
    { id: "suppliers", label: "Supplier Balances" },
    { id: "prices", label: "Price History" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Reports</h1>
          <p className="text-sm text-emerald-900/50">Computed from synced local data — works offline</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setReport(t.id)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${report === t.id ? "bg-emerald-700 text-white" : "bg-white border border-emerald-900/10 text-emerald-900/60 hover:bg-emerald-50"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* filters */}
      <Card className="p-4 flex flex-wrap gap-3 items-end">
        {(report === "register") && (
          <div className="w-44"><label className="text-xs font-semibold text-emerald-900/60">Date</label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        )}
        {(report === "meals" || report === "expenses") && (
          <div className="w-44"><label className="text-xs font-semibold text-emerald-900/60">Month</label><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></div>
        )}
        {(report === "purchases" || report === "wastage") && (
          <>
            <div className="w-44"><label className="text-xs font-semibold text-emerald-900/60">From</label><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
            <div className="w-44"><label className="text-xs font-semibold text-emerald-900/60">To</label><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          </>
        )}
        {report === "prices" && (
          <div className="w-64">
            <label className="text-xs font-semibold text-emerald-900/60">Item</label>
            <Select value={priceItem} onChange={(e) => setPriceItem(e.target.value)}>
              <option value="">— Select item —</option>
              {(items ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </div>
        )}
      </Card>

      {report === "register" && (
        <Card>
          <CardHeader title={`Daily Stock Register — ${fmtDate(date)}`} action={
            <Button variant="secondary" onClick={() => downloadCsv("daily-register.csv", ["Item", "Opening", "Received", "Issued", "Closing", "Unit"], register.map((r) => [itemName(r.itemId), r.opening, r.received, r.issued, r.closing, unitOf(r.itemId)]))} disabled={!register.length}>
              <Download size={15} /> CSV
            </Button>
          } />
          <Table head={["Item", "Opening", "Received", "Issued", "Closing", "Unit"]}>
            {register.map((r) => (
              <tr key={r.itemId}>
                <td className="px-4 py-3 font-medium">{itemName(r.itemId)}</td>
                <td className="px-4 py-3">{num(r.opening)}</td>
                <td className="px-4 py-3 text-emerald-700 font-semibold">{num(r.received)}</td>
                <td className="px-4 py-3 text-red-600 font-semibold">{num(r.issued)}</td>
                <td className="px-4 py-3 font-bold">{num(r.closing)}</td>
                <td className="px-4 py-3 text-emerald-900/50">{unitOf(r.itemId)}</td>
              </tr>
            ))}
          </Table>
          {!register.length && <p className="px-5 pb-5 text-sm text-emerald-900/50">No stock movements on this date.</p>}
        </Card>
      )}

      {report === "meals" && (
        <div className="grid lg:grid-cols-3 gap-5">
          <Card className="p-5"><div className="text-xs font-semibold uppercase text-emerald-900/50">Total Cost</div><div className="text-2xl font-bold">{money(mealStats.cost)}</div></Card>
          <Card className="p-5"><div className="text-xs font-semibold uppercase text-emerald-900/50">Servings</div><div className="text-2xl font-bold">{num(mealStats.servings, 0)}</div></Card>
          <Card className="p-5"><div className="text-xs font-semibold uppercase text-emerald-900/50">Meals</div><div className="text-2xl font-bold">{mealStats.count}</div></Card>
          <Card className="lg:col-span-3">
            <CardHeader title={`By Meal Type — ${month}`} />
            <Table head={["Type", "Meals", "Servings", "Cost", "Cost/Serving"]}>
              {mealStats.byType.map(([t, v]) => (
                <tr key={t}>
                  <td className="px-4 py-3 font-medium">{titleCase(t)}</td>
                  <td className="px-4 py-3">{v.meals}</td>
                  <td className="px-4 py-3">{num(v.servings, 0)}</td>
                  <td className="px-4 py-3 font-semibold">{money(v.cost)}</td>
                  <td className="px-4 py-3">{v.servings ? money(v.cost / v.servings) : "—"}</td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card className="lg:col-span-3">
            <CardHeader title="Top Meals by Cost" />
            <Table head={["Meal", "Date", "Servings", "Cost", "Per Person"]}>
              {mealStats.top.map((m) => {
                const served = Number(m.actual_servings ?? m.planned_servings ?? 0);
                return (
                  <tr key={m.id}>
                    <td className="px-4 py-3 font-medium">{m.name}</td>
                    <td className="px-4 py-3">{fmtDate(m.meal_date)}</td>
                    <td className="px-4 py-3">{served || "—"}</td>
                    <td className="px-4 py-3 font-semibold">{money(m.total_cost)}</td>
                    <td className="px-4 py-3">{served ? money(Number(m.total_cost) / served) : "—"}</td>
                  </tr>
                );
              })}
            </Table>
          </Card>
        </div>
      )}

      {report === "expenses" && (
        <div className="grid lg:grid-cols-3 gap-5">
          <Card className="p-5"><div className="text-xs font-semibold uppercase text-emerald-900/50">Expenses</div><div className="text-2xl font-bold">{money(expStats.expTotal)}</div></Card>
          <Card className="p-5"><div className="text-xs font-semibold uppercase text-emerald-900/50">Purchases</div><div className="text-2xl font-bold">{money(expStats.purchaseTotal)}</div></Card>
          <Card className="p-5"><div className="text-xs font-semibold uppercase text-emerald-900/50">Meal Costs</div><div className="text-2xl font-bold">{money(expStats.mealCost)}</div></Card>
          <Card className="lg:col-span-3">
            <CardHeader title={`Expenses by Category — ${month}`} />
            <Table head={["Category", "Count", "Total"]}>
              {expStats.byCat.map(([c, v]) => (
                <tr key={c}><td className="px-4 py-3 font-medium">{c}</td><td className="px-4 py-3">{v.count}</td><td className="px-4 py-3 font-semibold">{money(v.total)}</td></tr>
              ))}
            </Table>
          </Card>
        </div>
      )}

      {report === "purchases" && (
        <Card>
          <CardHeader title="Purchase Report" subtitle={`${purRows.length} purchases · total ${money(purRows.reduce((s, p) => s + Number(p.total), 0))}`} action={
            <Button variant="secondary" onClick={() => downloadCsv("purchases.csv", ["Date", "Invoice", "Supplier", "Total", "Paid", "Balance", "Status"], purRows.map((p) => [p.purchase_date, p.invoice_no, p.supplier_name, p.total, p.amount_paid, p.balance, p.status]))} disabled={!purRows.length}>
              <Download size={15} /> CSV
            </Button>
          } />
          <Table head={["Date", "Invoice", "Supplier", "Items", "Total", "Paid", "Balance", "Status"]}>
            {purRows.map((p) => (
              <tr key={p.id}>
                <td className="px-4 py-3">{fmtDate(p.purchase_date)}</td>
                <td className="px-4 py-3 font-medium">{p.invoice_no}</td>
                <td className="px-4 py-3">{p.supplier_name}</td>
                <td className="px-4 py-3">{(purchaseItems ?? []).filter((x) => x.purchase_id === p.id).length}</td>
                <td className="px-4 py-3 font-semibold">{money(p.total)}</td>
                <td className="px-4 py-3">{money(p.amount_paid)}</td>
                <td className="px-4 py-3">{money(p.balance)}</td>
                <td className="px-4 py-3"><Badge color={p.status === "paid" ? "green" : p.status === "partial" ? "amber" : "orange"}>{titleCase(p.status)}</Badge></td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {report === "wastage" && (
        <Card>
          <CardHeader title="Wastage Report" subtitle={`Total value ${money(wastageRows.reduce((s, w) => s + Number(w.value ?? 0), 0))}`} action={
            <Button variant="secondary" onClick={() => downloadCsv("wastage.csv", ["Date", "Item", "Qty", "Unit Cost", "Value", "Reason"], wastageRows.map((w) => [w.wastage_date, w.item_name, w.qty, w.unit_cost, w.value, w.reason]))} disabled={!wastageRows.length}>
              <Download size={15} /> CSV
            </Button>
          } />
          <Table head={["Date", "Item", "Qty", "Value", "Reason"]}>
            {wastageRows.map((w) => (
              <tr key={w.id}>
                <td className="px-4 py-3">{fmtDate(w.wastage_date)}</td>
                <td className="px-4 py-3 font-medium">{w.item_name} <span className="text-xs text-emerald-900/40">{w.unit}</span></td>
                <td className="px-4 py-3 font-semibold text-red-600">{num(w.qty)}</td>
                <td className="px-4 py-3">{money(w.value)}</td>
                <td className="px-4 py-3 text-emerald-900/60">{w.reason ?? "—"}</td>
              </tr>
            ))}
          </Table>
          {!wastageRows.length && <p className="px-5 pb-5 text-sm text-emerald-900/50">No wastage records in range.</p>}
        </Card>
      )}

      {report === "suppliers" && (
        <Card>
          <CardHeader title="Supplier Balances" action={
            <Button variant="secondary" onClick={() => downloadCsv("supplier-balances.csv", ["Supplier", "Purchased", "Paid", "Balance", "Phone"], supRows.map((s) => [s.name, s.purchased, s.paid, s.balance, s.phone]))} disabled={!supRows.length}>
              <Download size={15} /> CSV
            </Button>
          } />
          <Table head={["Supplier", "Purchased", "Paid", "Balance"]}>
            {supRows.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-3 font-medium">{s.name}</td>
                <td className="px-4 py-3">{money(s.purchased)}</td>
                <td className="px-4 py-3">{money(s.paid)}</td>
                <td className="px-4 py-3"><Badge color={s.balance > 0 ? "orange" : "green"}>{money(s.balance)}</Badge></td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {report === "prices" && (
        <Card>
          <CardHeader title={priceItem ? `Price History — ${itemName(priceItem)}` : "Price History"} subtitle="All purchase prices for the selected item" action={
            <Button variant="secondary" onClick={() => downloadCsv("price-history.csv", ["Date", "Invoice", "Supplier", "Qty", "Unit Price"], priceRows.map((r: any) => [r.date, r.invoice, r.supplier, r.qty, r.unit_price]))} disabled={!priceRows.length}>
              <Download size={15} /> CSV
            </Button>
          } />
          {!priceItem ? <p className="px-5 pb-5 text-sm text-emerald-900/50">Select an item above.</p> : (
            <Table head={["Date", "Invoice", "Supplier", "Qty", "Unit Price"]}>
              {priceRows.map((r: any) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">{fmtDate(r.date)}</td>
                  <td className="px-4 py-3 font-medium">{r.invoice}</td>
                  <td className="px-4 py-3">{r.supplier}</td>
                  <td className="px-4 py-3">{num(r.qty)}</td>
                  <td className="px-4 py-3 font-semibold">{money(r.unit_price)}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
