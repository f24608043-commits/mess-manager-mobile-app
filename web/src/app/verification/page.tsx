"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, CheckCircle2, XCircle } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate, fmtDateTime, num, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateAdjustment, localDecideAdjustment } from "@/lib/sync";
import { useSession } from "@/lib/session";

export default function VerificationPage() {
  const { user } = useSession();
  const isAdmin = user?.role === "admin";
  const [statusFilter, setStatusFilter] = useState("all");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ item_id: "", warehouse_id: "", actual_qty: "", reason: "" });
  const [saving, setSaving] = useState(false);

  const rows = useLiveQuery(async () => {
    let r = (await db.stock_adjustments.toArray()).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
    if (statusFilter !== "all") r = r.filter((x) => x.status === statusFilter);
    const items = await db.items.toArray();
    const whs = await db.warehouses.toArray();
    const units = await db.units.toArray();
    const users = await db.users.toArray();
    const iMap = new Map(items.map((i) => [i.id, i]));
    const wMap = new Map(whs.map((w) => [w.id, w.name]));
    const uMap = new Map(units.map((u) => [u.id, u.code]));
    const usrMap = new Map(users.map((u) => [u.id, u.display_name]));
    return r.map((x) => {
      const it = iMap.get(x.item_id);
      return {
        ...x,
        item_name: it?.name,
        unit_code: it?.unit_id ? uMap.get(it.unit_id) : undefined,
        warehouse_name: wMap.get(x.warehouse_id),
        requested_by_name: x.requested_by ? usrMap.get(x.requested_by) : undefined,
      };
    });
  }, [statusFilter]);

  const items = useLiveQuery(() => db.items.toArray(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);
  const balances = useLiveQuery(() => db.stock_balances.toArray(), []);

  async function save() {
    if (!form.item_id || !form.warehouse_id || form.actual_qty === "") return;
    setSaving(true);
    try {
      await localCreateAdjustment({
        item_id: form.item_id, warehouse_id: form.warehouse_id,
        actual_qty: Number(form.actual_qty), reason: form.reason || undefined,
      });
      setShowAdd(false);
      setForm({ item_id: "", warehouse_id: "", actual_qty: "", reason: "" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Stock Verification</h1>
          <p className="text-sm text-emerald-900/50">Physical counts and stock adjustments</p>
        </div>
        <div className="flex gap-2">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
            {["all", "pending", "approved", "rejected"].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
          </Select>
          <Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Count</Button>
        </div>
      </div>

      <Card>
        {!rows?.length ? (
          <EmptyState title="No adjustments" hint="Submit a physical count to compare actual vs system stock." />
        ) : (
          <Table head={["Date", "Item", "Warehouse", "System", "Actual", "Diff", "Reason", "Status", ""]}>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3 whitespace-nowrap">{fmtDate(r.created_at)}</td>
                <td className="px-4 py-3 font-medium">{r.item_name}</td>
                <td className="px-4 py-3">{r.warehouse_name}</td>
                <td className="px-4 py-3">{num(r.system_qty)}</td>
                <td className="px-4 py-3 font-semibold">{num(r.actual_qty)} {r.unit_code ?? ""}</td>
                <td className={`px-4 py-3 font-bold ${Number(r.difference) > 0 ? "text-emerald-700" : Number(r.difference) < 0 ? "text-red-600" : "text-emerald-900/40"}`}>
                  {Number(r.difference) > 0 ? "+" : ""}{num(r.difference)}
                </td>
                <td className="px-4 py-3 text-emerald-900/60 text-xs">{r.reason ?? "—"}</td>
                <td className="px-4 py-3"><Badge color={r.status === "approved" ? "green" : r.status === "rejected" ? "red" : "amber"}>{titleCase(r.status)}</Badge></td>
                <td className="px-4 py-3 text-right">
                  {isAdmin && r.status === "pending" && (
                    <div className="flex gap-1 justify-end">
                      <Button variant="success" className="!px-2.5 !py-1.5" onClick={() => localDecideAdjustment(r.id, true)} title="Approve"><CheckCircle2 size={15} /></Button>
                      <Button variant="danger" className="!px-2.5 !py-1.5" onClick={() => localDecideAdjustment(r.id, false)} title="Reject"><XCircle size={15} /></Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="New Stock Count">
        <div className="space-y-4">
          <Field label="Item *">
            <Select value={form.item_id} onChange={(e) => setForm({ ...form, item_id: e.target.value })}>
              <option value="">— Select —</option>
              {(items ?? []).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
          <Field label="Warehouse *">
            <Select value={form.warehouse_id} onChange={(e) => setForm({ ...form, warehouse_id: e.target.value })}>
              <option value="">— Select —</option>
              {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
          <Field label="Actual Qty (counted) *">
            <Input type="number" min="0" step="any" value={form.actual_qty} onChange={(e) => setForm({ ...form, actual_qty: e.target.value })} />
          </Field>
          {form.item_id && form.warehouse_id && (() => {
            const bal = (balances ?? []).find((b) => b.item_id === form.item_id && b.warehouse_id === form.warehouse_id);
            return bal ? <p className="text-sm text-emerald-900/60">System shows <b>{num(bal.qty)}</b> — difference will be <b>{num(Number(form.actual_qty || 0) - Number(bal.qty))}</b>.</p> : null;
          })()}
          <Field label="Reason"><Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Monthly verification" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !form.item_id || !form.warehouse_id || form.actual_qty === ""}>{saving ? "Saving…" : "Submit Count"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
