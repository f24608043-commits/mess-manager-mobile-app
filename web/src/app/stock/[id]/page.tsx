"use client";

import { use, useMemo, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, PackagePlus, PackageMinus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { money, num, fmtDateTime, titleCase } from "@/lib/format";
import { Button, Card, CardHeader, Badge, Table, Modal, Field, Input, Select, EmptyState, StockBadge } from "@/components/ui";
import { localCreatePurchase, localCreateIssue, localCreateWastage } from "@/lib/sync";

type Action = "receive" | "issue" | "wastage" | null;

export default function ItemDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [action, setAction] = useState<Action>(null);
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const item = useLiveQuery(async () => {
    const it = await db.items.get(id);
    if (!it) return null;
    const cat = it.category_id ? await db.categories.get(it.category_id) : null;
    const unit = it.unit_id ? await db.units.get(it.unit_id) : null;
    return { ...it, category_name: cat?.name, unit_code: unit?.code, unit_name: unit?.name };
  }, [id]);

  const balances = useLiveQuery(async () => {
    const rows = await db.stock_balances.where("item_id").equals(id).toArray();
    const whs = await db.warehouses.toArray();
    const whMap = new Map(whs.map((w) => [w.id, w.name]));
    return rows.map((b) => ({ ...b, warehouse_name: whMap.get(b.warehouse_id) ?? "—" }));
  }, [id]);

  const movements = useLiveQuery(async () => {
    const rows = await db.stock_movements.where("item_id").equals(id).reverse().sortBy("occurred_at");
    const whs = await db.warehouses.toArray();
    const whMap = new Map(whs.map((w) => [w.id, w.name]));
    return rows.slice(0, 50).map((m) => ({ ...m, warehouse_name: whMap.get(m.warehouse_id) ?? "—" }));
  }, [id]);

  const suppliers = useLiveQuery(() => db.suppliers.toArray(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);

  const totalQty = useMemo(() => (balances ?? []).reduce((s, b) => s + Number(b.qty ?? 0), 0), [balances]);
  const totalValue = useMemo(
    () => (balances ?? []).reduce((s, b) => s + Number(b.qty ?? 0) * Number(b.avg_cost ?? 0), 0),
    [balances]
  );

  if (item === undefined) return <div className="text-emerald-900/50">Loading…</div>;
  if (!item) return <EmptyState title="Item not found" action={<Link href="/stock"><Button variant="secondary">Back to stock</Button></Link>} />;

  async function submit() {
    const q = Number(qty);
    if (!(q > 0)) return;
    setSaving(true);
    try {
      if (action === "receive") {
        await localCreatePurchase({
          invoice_no: `MANUAL-${Date.now()}`,
          supplier_id: supplierId || null,
          warehouse_id: warehouseId || warehouses?.[0]?.id || null,
          items: [{ item_id: id, qty: q, unit_price: Number(price) || 0 }],
        });
      } else if (action === "issue") {
        await localCreateIssue({
          warehouse_id: warehouseId || warehouses?.[0]?.id || "",
          purpose: reason || "Manual issue",
          items: [{ item_id: id, qty: q }],
        });
      } else if (action === "wastage") {
        await localCreateWastage({
          item_id: id,
          warehouse_id: warehouseId || warehouses?.[0]?.id || "",
          qty: q,
          reason: reason || undefined,
        });
      }
      setAction(null); setQty(""); setPrice(""); setReason(""); setSupplierId("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <Link href="/stock" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-800">
        <ArrowLeft size={16} /> Back to Stock
      </Link>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-emerald-950">{item.name}</h1>
            {item.name_ur && <p className="text-emerald-900/50">{item.name_ur}</p>}
            <div className="flex flex-wrap gap-2 mt-2 text-sm text-emerald-900/60">
              <span>Category: {item.category_name ?? "—"}</span>
              <span>·</span>
              <span>Unit: {item.unit_name ?? "—"} ({item.unit_code ?? ""})</span>
              {item.storage_location && <><span>·</span><span>Location: {item.storage_location}</span></>}
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="success" onClick={() => setAction("receive")}><PackagePlus size={16} /> Receive</Button>
            <Button variant="secondary" onClick={() => setAction("issue")}><PackageMinus size={16} /> Issue</Button>
            <Button variant="danger" onClick={() => setAction("wastage")}><Trash2 size={16} /> Wastage</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-5">
          <div className="rounded-xl bg-emerald-50/60 p-4">
            <div className="text-xs font-semibold uppercase text-emerald-900/50">Total Qty</div>
            <div className="text-xl font-bold text-emerald-950">{num(totalQty)} <span className="text-sm font-normal">{item.unit_code}</span></div>
          </div>
          <div className="rounded-xl bg-emerald-50/60 p-4">
            <div className="text-xs font-semibold uppercase text-emerald-900/50">Stock Value</div>
            <div className="text-xl font-bold text-emerald-950">{money(totalValue)}</div>
          </div>
          <div className="rounded-xl bg-emerald-50/60 p-4">
            <div className="text-xs font-semibold uppercase text-emerald-900/50">Min Stock</div>
            <div className="text-xl font-bold text-emerald-950">{num(item.min_stock)}</div>
          </div>
          <div className="rounded-xl bg-emerald-50/60 p-4">
            <div className="text-xs font-semibold uppercase text-emerald-900/50">Status</div>
            <div className="mt-1"><StockBadge qty={totalQty} minStock={Number(item.min_stock ?? 0)} /></div>
          </div>
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader title="Balances by Warehouse" />
          <div className="px-5 pb-5">
            {!balances?.length ? (
              <p className="text-sm text-emerald-900/50 py-4">No stock recorded yet.</p>
            ) : (
              <Table head={["Warehouse", "Qty", "Avg Cost", "Value"]}>
                {balances.map((b) => (
                  <tr key={b.pk}>
                    <td className="px-4 py-3 font-medium">{b.warehouse_name}</td>
                    <td className="px-4 py-3 font-semibold">{num(b.qty)} {item.unit_code}</td>
                    <td className="px-4 py-3">{money(b.avg_cost)}</td>
                    <td className="px-4 py-3">{money(Number(b.qty) * Number(b.avg_cost))}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Recent Movements" />
          <div className="px-5 pb-5 max-h-[420px] overflow-y-auto">
            {!movements?.length ? (
              <p className="text-sm text-emerald-900/50 py-4">No movements yet.</p>
            ) : (
              <div className="space-y-2">
                {movements.map((m) => (
                  <div key={m.id} className="flex items-center justify-between rounded-xl border border-emerald-950/5 px-3.5 py-2.5 text-sm">
                    <div>
                      <div className="font-semibold text-emerald-950">{titleCase(m.type)}</div>
                      <div className="text-xs text-emerald-900/50">{fmtDateTime(m.occurred_at)} · {m.warehouse_name}</div>
                    </div>
                    <div className={`font-bold ${Number(m.qty) >= 0 ? "text-emerald-700" : "text-red-600"}`}>
                      {Number(m.qty) >= 0 ? "+" : ""}{num(m.qty)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      </div>

      <Modal open={!!action} onClose={() => setAction(null)} title={action === "receive" ? "Receive Stock" : action === "issue" ? "Issue Stock" : "Record Wastage"}>
        <div className="space-y-4">
          <Field label={`Quantity (${item.unit_code ?? "units"}) *`}>
            <Input type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
          </Field>
          {action === "receive" && (
            <>
              <Field label="Unit Price (Rs.)">
                <Input type="number" min="0" step="any" value={price} onChange={(e) => setPrice(e.target.value)} />
              </Field>
              <Field label="Supplier">
                <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">— Walk-in / none —</option>
                  {(suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            </>
          )}
          <Field label="Warehouse">
            <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
          <Field label={action === "wastage" ? "Reason" : "Note / Purpose"}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={action === "wastage" ? "e.g. Spoiled" : "e.g. Kitchen use"} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAction(null)}>Cancel</Button>
            <Button onClick={submit} disabled={saving || !(Number(qty) > 0)}>
              {saving ? "Saving…" : "Confirm"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
