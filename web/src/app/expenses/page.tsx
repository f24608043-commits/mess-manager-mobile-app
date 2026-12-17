"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus } from "lucide-react";
import { Suspense } from "react";
import { db } from "@/lib/db";
import { fmtDate, money, num, titleCase } from "@/lib/format";
import { Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateExpense } from "@/lib/sync";

function ExpensesInner() {
  const params = useSearchParams();
  const [showAdd, setShowAdd] = useState(params.get("new") === "1");
  const [form, setForm] = useState({ category_id: "", amount: "", expense_date: new Date().toISOString().slice(0, 10), method: "cash", description: "" });
  const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));

  const rows = useLiveQuery(async () => {
    const ex = await db.expenses.orderBy("expense_date").reverse().toArray();
    const cats = await db.categories.where("type").equals("expense").toArray();
    const cMap = new Map(cats.map((c) => [c.id, c.name]));
    return ex.map((e) => ({ ...e, category_name: e.category_id ? cMap.get(e.category_id) : null }));
  }, []);
  const categories = useLiveQuery(() => db.categories.where("type").equals("expense").toArray(), []);

  const filtered = useMemo(
    () => (rows ?? []).filter((e) => !month || String(e.expense_date).startsWith(month)),
    [rows, month]
  );
  const total = filtered.reduce((s, e) => s + Number(e.amount ?? 0), 0);

  async function save() {
    if (!(Number(form.amount) > 0)) return;
    setSaving(true);
    try {
      await localCreateExpense({
        category_id: form.category_id || null,
        amount: Number(form.amount),
        expense_date: form.expense_date,
        method: form.method,
        description: form.description || undefined,
      });
      setShowAdd(false);
      setForm({ category_id: "", amount: "", expense_date: new Date().toISOString().slice(0, 10), method: "cash", description: "" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Expenses</h1>
          <p className="text-sm text-emerald-900/50">{filtered.length} records · total {money(total)}</p>
        </div>
        <div className="flex gap-2">
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-40" />
          <Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Expense</Button>
        </div>
      </div>

      <Card>
        {!filtered.length ? (
          <EmptyState title="No expenses" action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Expense</Button>} />
        ) : (
          <Table head={["Date", "Description", "Category", "Method", "Amount"]}>
            {filtered.map((e) => (
              <tr key={e.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3">{fmtDate(e.expense_date)}</td>
                <td className="px-4 py-3 font-medium">{e.description ?? "—"}</td>
                <td className="px-4 py-3">{e.category_name ?? "—"}</td>
                <td className="px-4 py-3"><span className="text-xs font-semibold uppercase text-emerald-900/50">{titleCase(e.method)}</span></td>
                <td className="px-4 py-3 font-bold text-emerald-950">{money(e.amount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add Expense">
        <div className="space-y-4">
          <Field label="Amount (Rs.) *"><Input type="number" min="0" step="any" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} autoFocus /></Field>
          <Field label="Description"><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="e.g. Gas cylinder, vegetables" /></Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <Select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
                <option value="">— None —</option>
                {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Date"><Input type="date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></Field>
          </div>
          <Field label="Method">
            <Select value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
              {["cash", "bank_transfer", "cheque", "card", "other"].map((m) => <option key={m} value={m}>{titleCase(m)}</option>)}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !(Number(form.amount) > 0)}>{saving ? "Saving…" : "Save Expense"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default function ExpensesPage() {
  return <Suspense fallback={null}><ExpensesInner /></Suspense>;
}
