"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Save } from "lucide-react";
import { api, isOnline } from "@/lib/api";
import { db } from "@/lib/db";
import { money, currentMonth } from "@/lib/format";
import { Button, Card, CardHeader, Field, Input } from "@/components/ui";

export default function BudgetsPage() {
  const month = currentMonth();
  const [amount, setAmount] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const budgets = useLiveQuery(() => db.budgets.toArray(), []);
  const expenses = useLiveQuery(() => db.expenses.toArray(), []);
  const purchases = useLiveQuery(() => db.purchases.toArray(), []);

  const budget = useMemo(() => (budgets ?? []).find((b) => String(b.month).startsWith(month)), [budgets, month]);
  const spent = useMemo(() => {
    const exp = (expenses ?? [])
      .filter((e) => String(e.expense_date).startsWith(month))
      .reduce((s, e) => s + Number(e.amount ?? 0), 0);
    const pur = (purchases ?? [])
      .filter((p) => p.status !== "cancelled" && String(p.purchase_date).startsWith(month))
      .reduce((s, p) => s + Number(p.total ?? 0), 0);
    return exp + pur;
  }, [expenses, purchases, month]);

  const current = budget ? Number(budget.amount) : 0;
  const pct = current > 0 ? Math.min(100, (spent / current) * 100) : 0;

  async function save() {
    if (!(Number(amount) >= 0)) return;
    setSaving(true); setMsg(null);
    try {
      if (isOnline()) {
        await api(`/api/budgets/${month}`, { method: "PUT", body: { amount: Number(amount) } });
      }
      // update local
      const existing = (budgets ?? []).find((b) => String(b.month).startsWith(month));
      if (existing) {
        await db.budgets.update(existing.id, { amount: Number(amount), month: `${month}-01` });
      } else {
        await db.budgets.add({ id: crypto.randomUUID(), org_id: "", month: `${month}-01`, amount: Number(amount) });
      }
      setMsg("Budget saved.");
      setAmount("");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to save");
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold text-emerald-950">Budgets</h1>
        <p className="text-sm text-emerald-900/50">Monthly spending budget for {month}</p>
      </div>

      <Card className="p-6">
        <div className="flex justify-between items-baseline mb-2">
          <span className="text-sm font-semibold text-emerald-900/60">Spent this month</span>
          <span className="text-lg font-bold text-emerald-950">{money(spent)} <span className="text-sm font-normal text-emerald-900/50">/ {money(current || null)}</span></span>
        </div>
        <div className="h-3 rounded-full bg-emerald-950/5 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${pct > 90 ? "bg-red-500" : pct > 70 ? "bg-orange-500" : "bg-emerald-600"}`}
            style={{ width: `${current > 0 ? pct : 0}%` }}
          />
        </div>
        <p className="text-xs text-emerald-900/50 mt-2">{current > 0 ? `${pct.toFixed(0)}% of budget used` : "No budget set for this month"}</p>
      </Card>

      <Card className="p-6">
        <CardHeader title={`Set Budget — ${month}`} />
        <div className="px-5 pb-5 flex gap-3 items-end">
          <Field label="Monthly Budget (Rs.)">
            <Input type="number" min="0" step="any" value={amount || String(current || "")} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 150000" className="w-48" />
          </Field>
          <Button onClick={save} disabled={saving}><Save size={16} /> {saving ? "Saving…" : "Save"}</Button>
        </div>
        {msg && <p className="px-5 pb-4 text-sm text-emerald-700 font-medium">{msg}</p>}
      </Card>
    </div>
  );
}
