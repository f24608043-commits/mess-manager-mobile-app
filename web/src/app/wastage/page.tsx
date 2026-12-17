"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus } from "lucide-react";
import { db, itemsWithStock } from "@/lib/db";
import { fmtDate, money, num, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateWastage } from "@/lib/sync";

export default function WastagePage() {
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ item_id: "", warehouse_id: "", qty: "", reason: "", wastage_date: new Date().toISOString().slice(0, 10) });
  const [saving, setSaving] = useState(false);

  const rows = useLiveQuery(async () => {
    const w = await db.wastage.orderBy("wastage_date").reverse().toArray();
    const items = await db.items.toArray();
    const whs = await db.warehouses.toArray();
    const units = await db.units.toArray();
    const iMap = new Map(items.map((i) => [i.id, i]));
    const wMap = new Map(whs.map((x) => [x.id, x.name]));
    const uMap = new Map(units.map((u) => [u.id, u.code]));
    return w.map((r) => {
      const it = iMap.get(r.item_id);
      return { ...r, item_name: it?.name, unit_code: it?.unit_id ? uMap.get(it.unit_id) : undefined, warehouse_name: wMap.get(r.warehouse_id) };
    });
  }, []);
  const items = useLiveQuery(() => itemsWithStock(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);

  const totalValue = (rows ?? []).reduce((s, r) => s + Number(r.value ?? 0), 0);

  async function save() {
    if (!form.item_id || !(Number(form.qty) > 0) || !form.warehouse_id) return;
    setSaving(true);
    try {
      await localCreateWastage({
        item_id: form.item_id, warehouse_id: form.warehouse_id,
        qty: Number(form.qty), reason: form.reason || undefined,
        wastage_date: form.wastage_date,
      });
      setShowAdd(false);
      setForm({ item_id: "", warehouse_id: "", qty: "", reason: "", wastage_date: new Date().toISOString().slice(0, 10) });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Wastage</h1>
          <p className="text-sm text-emerald-900/50">{rows?.length ?? 0} records · total value {money(totalValue)}</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus size={16} /> Record Wastage</Button>
      </div>

      <Card>
        {!rows?.length ? (
          <EmptyState title="No wastage recorded" action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> Record Wastage</Button>} />
        ) : (
          <Table head={["Date", "Item", "Qty", "Value", "Reason", "Warehouse"]}>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3">{fmtDate(r.wastage_date)}</td>
                <td className="px-4 py-3 font-medium">{r.item_name}</td>
                <td className="px-4 py-3 font-semibold text-red-600">{num(r.qty)} {r.unit_code ?? ""}</td>
                <td className="px-4 py-3">{money(r.value)}</td>
                <td className="px-4 py-3 text-emerald-900/60">{r.reason ?? "—"}</td>
                <td className="px-4 py-3">{r.warehouse_name}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Record Wastage">
        <div className="space-y-4">
          <Field label="Item *">
            <Select value={form.item_id} onChange={(e) => setForm({ ...form, item_id: e.target.value })}>
              <option value="">— Select —</option>
              {(items ?? []).map((i) => <option key={i.id} value={i.id}>{i.name} ({num(i.qty)} {i.unit_code} avail)</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Warehouse *">
              <Select value={form.warehouse_id} onChange={(e) => setForm({ ...form, warehouse_id: e.target.value })}>
                <option value="">— Select —</option>
                {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
            <Field label="Date"><Input type="date" value={form.wastage_date} onChange={(e) => setForm({ ...form, wastage_date: e.target.value })} /></Field>
          </div>
          <Field label="Quantity *"><Input type="number" min="0" step="any" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
          <Field label="Reason"><Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Spoiled, dropped" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button variant="danger" onClick={save} disabled={saving}>{saving ? "Saving…" : "Record"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
