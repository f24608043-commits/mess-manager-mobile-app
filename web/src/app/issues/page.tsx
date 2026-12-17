"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Trash2 } from "lucide-react";
import { db, itemsWithStock } from "@/lib/db";
import { fmtDateTime, num, titleCase } from "@/lib/format";
import { Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateIssue } from "@/lib/sync";

interface Line { item_id: string; qty: string }

export default function IssuesPage() {
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ warehouse_id: "", purpose: "", recipient: "", note: "" });
  const [lines, setLines] = useState<Line[]>([{ item_id: "", qty: "" }]);
  const [saving, setSaving] = useState(false);

  const issues = useLiveQuery(async () => {
    const rows = await db.stock_issues.orderBy("issued_at").reverse().toArray();
    const items = await db.stock_issue_items.toArray();
    const whs = await db.warehouses.toArray();
    const whMap = new Map(whs.map((w) => [w.id, w.name]));
    const allItems = await db.items.toArray();
    const iMap = new Map(allItems.map((i) => [i.id, i.name]));
    return rows.map((i) => ({
      ...i,
      warehouse_name: whMap.get(i.warehouse_id) ?? "—",
      items: items.filter((x) => x.issue_id === i.id).map((x) => ({ ...x, item_name: iMap.get(x.item_id) })),
    }));
  }, []);
  const items = useLiveQuery(() => itemsWithStock(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);

  const totalOut = useMemo(() => {
    let t = 0;
    (issues ?? []).forEach((i) => i.items?.forEach(() => {}));
    return t;
  }, [issues]);
  void totalOut;

  async function save() {
    const valid = lines.filter((l) => l.item_id && Number(l.qty) > 0);
    if (!form.warehouse_id || !form.purpose.trim() || !valid.length) return;
    setSaving(true);
    try {
      await localCreateIssue({
        warehouse_id: form.warehouse_id,
        purpose: form.purpose.trim(),
        recipient: form.recipient || undefined,
        note: form.note || undefined,
        items: valid.map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })),
      });
      setShowAdd(false);
      setLines([{ item_id: "", qty: "" }]);
      setForm({ warehouse_id: "", purpose: "", recipient: "", note: "" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Stock Issues</h1>
          <p className="text-sm text-emerald-900/50">Stock issued to kitchen, events or recipients</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Issue</Button>
      </div>

      <Card>
        {!issues?.length ? (
          <EmptyState title="No issues recorded" hint="Issue stock out of a warehouse to the kitchen or other recipients." action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Issue</Button>} />
        ) : (
          <Table head={["Date", "Purpose", "Recipient", "Warehouse", "Items", "Note"]}>
            {issues.map((i) => (
              <tr key={i.id} className="hover:bg-emerald-50/40 align-top">
                <td className="px-4 py-3 whitespace-nowrap">{fmtDateTime(i.issued_at)}</td>
                <td className="px-4 py-3 font-semibold">{i.purpose}</td>
                <td className="px-4 py-3">{i.recipient ?? "—"}</td>
                <td className="px-4 py-3">{i.warehouse_name}</td>
                <td className="px-4 py-3">
                  <div className="space-y-0.5">
                    {(i.items ?? []).map((x) => (
                      <div key={x.id} className="text-xs">{x.item_name}: <b>{num(x.qty)}</b></div>
                    ))}
                  </div>
                </td>
                <td className="px-4 py-3 text-emerald-900/60 text-xs">{i.note ?? "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="New Stock Issue" wide>
        <div className="space-y-4">
          <div className="grid md:grid-cols-3 gap-4">
            <Field label="Warehouse *">
              <Select value={form.warehouse_id} onChange={(e) => setForm({ ...form, warehouse_id: e.target.value })}>
                <option value="">— Select —</option>
                {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
            <Field label="Purpose *"><Input value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="e.g. Kitchen issue" /></Field>
            <Field label="Recipient"><Input value={form.recipient} onChange={(e) => setForm({ ...form, recipient: e.target.value })} /></Field>
          </div>
          <Field label="Note"><Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold">Items</span>
              <Button variant="secondary" onClick={() => setLines([...lines, { item_id: "", qty: "" }])}><Plus size={14} /> Add</Button>
            </div>
            <div className="space-y-2">
              {lines.map((l, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-8">
                    <Select value={l.item_id} onChange={(e) => setLines(lines.map((x, xi) => xi === i ? { ...x, item_id: e.target.value } : x))}>
                      <option value="">— Select item —</option>
                      {(items ?? []).map((it) => <option key={it.id} value={it.id}>{it.name}{it.unit_code ? ` (${it.unit_code})` : ""} — {num(it.qty)} avail</option>)}
                    </Select>
                  </div>
                  <div className="col-span-3"><Input type="number" min="0" step="any" placeholder="Qty" value={l.qty} onChange={(e) => setLines(lines.map((x, xi) => xi === i ? { ...x, qty: e.target.value } : x))} /></div>
                  <div className="col-span-1"><button onClick={() => setLines(lines.filter((_, x) => x !== i))} className="p-2 text-red-500 hover:bg-red-50 rounded-lg" disabled={lines.length === 1}><Trash2 size={15} /></button></div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving}>{saving ? "Saving…" : "Issue Stock"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
