"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, CheckCircle2 } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate, num, titleCase } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateTransfer, localCompleteTransfer } from "@/lib/sync";

export default function TransfersPage() {
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ item_id: "", from_warehouse_id: "", to_warehouse_id: "", qty: "", note: "" });
  const [saving, setSaving] = useState(false);

  const rows = useLiveQuery(async () => {
    const t = (await db.stock_transfers.toArray()).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    const items = await db.items.toArray();
    const whs = await db.warehouses.toArray();
    const iMap = new Map(items.map((i) => [i.id, i.name]));
    const wMap = new Map(whs.map((w) => [w.id, w.name]));
    return t.map((x) => ({
      ...x,
      item_name: iMap.get(x.item_id),
      from_name: wMap.get(x.from_warehouse_id),
      to_name: wMap.get(x.to_warehouse_id),
    }));
  }, []);
  const items = useLiveQuery(() => db.items.toArray(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);

  async function save() {
    if (!form.item_id || !form.from_warehouse_id || !form.to_warehouse_id || !(Number(form.qty) > 0)) return;
    if (form.from_warehouse_id === form.to_warehouse_id) return;
    setSaving(true);
    try {
      await localCreateTransfer({
        item_id: form.item_id, from_warehouse_id: form.from_warehouse_id,
        to_warehouse_id: form.to_warehouse_id, qty: Number(form.qty),
        note: form.note || undefined,
      });
      setShowAdd(false);
      setForm({ item_id: "", from_warehouse_id: "", to_warehouse_id: "", qty: "", note: "" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Transfers</h1>
          <p className="text-sm text-emerald-900/50">Move stock between warehouses</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Transfer</Button>
      </div>

      <Card>
        {!rows?.length ? (
          <EmptyState title="No transfers" action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Transfer</Button>} />
        ) : (
          <Table head={["Date", "Item", "From", "To", "Qty", "Status", ""]}>
            {rows.map((t) => (
              <tr key={t.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3">{fmtDate(t.created_at)}</td>
                <td className="px-4 py-3 font-medium">{t.item_name}</td>
                <td className="px-4 py-3">{t.from_name}</td>
                <td className="px-4 py-3">{t.to_name}</td>
                <td className="px-4 py-3 font-semibold">{num(t.qty)}</td>
                <td className="px-4 py-3"><Badge color={t.status === "completed" ? "green" : "amber"}>{titleCase(t.status)}</Badge></td>
                <td className="px-4 py-3 text-right">
                  {t.status === "pending" && (
                    <Button variant="success" className="!px-3 !py-1.5 text-xs" onClick={() => localCompleteTransfer(t.id)}>
                      <CheckCircle2 size={14} /> Complete
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="New Transfer">
        <div className="space-y-4">
          <Field label="Item *">
            <Select value={form.item_id} onChange={(e) => setForm({ ...form, item_id: e.target.value })}>
              <option value="">— Select —</option>
              {(items ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="From Warehouse *">
              <Select value={form.from_warehouse_id} onChange={(e) => setForm({ ...form, from_warehouse_id: e.target.value })}>
                <option value="">— Select —</option>
                {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
            <Field label="To Warehouse *">
              <Select value={form.to_warehouse_id} onChange={(e) => setForm({ ...form, to_warehouse_id: e.target.value })}>
                <option value="">— Select —</option>
                {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Quantity *"><Input type="number" min="0" step="any" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
          <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || form.from_warehouse_id === form.to_warehouse_id}>{saving ? "Saving…" : "Create Transfer"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
