"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Search } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate, money, num } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Table } from "@/components/ui";
import { localCreateSupplier } from "@/lib/sync";

export default function SuppliersPage() {
  const [q, setQ] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "", notes: "" });
  const [saving, setSaving] = useState(false);

  const data = useLiveQuery(async () => {
    const [suppliers, purchases, payments] = await Promise.all([
      db.suppliers.toArray(), db.purchases.toArray(), db.supplier_payments.toArray(),
    ]);
    return suppliers.map((s) => {
      const pur = purchases.filter((p) => p.supplier_id === s.id && p.status !== "cancelled");
      const purchased = pur.reduce((x, p) => x + Number(p.total ?? 0), 0);
      // amount_paid on the purchase covers purchase-linked payments; add standalone payments
      const paidTotal = pur.reduce((x, p) => x + Number(p.amount_paid ?? 0), 0)
        + payments.filter((p) => p.supplier_id === s.id && !p.purchase_id).reduce((x, p) => x + Number(p.amount ?? 0), 0);
      return { ...s, purchased, paid: paidTotal, balance: purchased - paidTotal, purchase_count: pur.length };
    });
  }, []);

  const filtered = useMemo(() => {
    let rows = data ?? [];
    if (q) {
      const s = q.toLowerCase();
      rows = rows.filter((r) => r.name.toLowerCase().includes(s) || r.phone?.includes(q));
    }
    return rows.sort((a, b) => b.balance - a.balance);
  }, [data, q]);

  async function save() {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await localCreateSupplier(form);
      setShowAdd(false);
      setForm({ name: "", phone: "", address: "", notes: "" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Suppliers</h1>
          <p className="text-sm text-emerald-900/50">{filtered.length} suppliers</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Supplier</Button>
      </div>

      <div className="relative max-w-sm">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-900/40" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search suppliers…" className="pl-10" />
      </div>

      <Card>
        {!filtered.length ? (
          <EmptyState title="No suppliers" action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Supplier</Button>} />
        ) : (
          <Table head={["Name", "Phone", "Purchases", "Purchased", "Paid", "Balance"]}>
            {filtered.map((s) => (
              <tr key={s.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3">
                  <Link href={`/suppliers/${s.id}`} className="font-semibold text-emerald-950 hover:text-emerald-700">{s.name}</Link>
                </td>
                <td className="px-4 py-3">{s.phone ?? "—"}</td>
                <td className="px-4 py-3">{s.purchase_count}</td>
                <td className="px-4 py-3">{money(s.purchased)}</td>
                <td className="px-4 py-3">{money(s.paid)}</td>
                <td className="px-4 py-3">
                  <Badge color={s.balance > 0 ? "orange" : "green"}>{money(s.balance)}</Badge>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add Supplier">
        <div className="space-y-4">
          <Field label="Name *"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Phone"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
          <Field label="Address"><Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
          <Field label="Notes"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !form.name.trim()}>{saving ? "Saving…" : "Save"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
