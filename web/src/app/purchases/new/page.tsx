"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Trash2, Save, ArrowLeft } from "lucide-react";
import Link from "next/link";
import { db, itemsWithStock } from "@/lib/db";
import { money, num, today } from "@/lib/format";
import { Button, Card, CardHeader, Field, Input, Select, Badge } from "@/components/ui";
import { localCreatePurchase } from "@/lib/sync";

interface Line {
  item_id: string;
  qty: string;
  unit_price: string;
  expiry_date: string;
}

export default function NewPurchasePage() {
  const router = useRouter();
  const [invoiceNo, setInvoiceNo] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today());
  const [transport, setTransport] = useState("0");
  const [discount, setDiscount] = useState("0");
  const [amountPaid, setAmountPaid] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [lines, setLines] = useState<Line[]>([{ item_id: "", qty: "", unit_price: "", expiry_date: "" }]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = useLiveQuery(() => itemsWithStock(), []);
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);

  const subtotal = lines.reduce((s, l) => s + (Number(l.qty) || 0) * (Number(l.unit_price) || 0), 0);
  const total = subtotal + (Number(transport) || 0) - (Number(discount) || 0);
  const remaining = total - (Number(amountPaid) || 0);

  function setLine(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }

  async function save() {
    setError(null);
    const valid = lines.filter((l) => l.item_id && Number(l.qty) > 0);
    if (!invoiceNo.trim()) return setError("Invoice number is required.");
    if (!valid.length) return setError("Add at least one item line.");
    setSaving(true);
    try {
      const id = await localCreatePurchase({
        invoice_no: invoiceNo.trim(),
        supplier_id: supplierId || null,
        purchase_date: purchaseDate,
        transport: Number(transport) || 0,
        discount: Number(discount) || 0,
        amount_paid: Number(amountPaid) || 0,
        payment_method: paymentMethod,
        notes: notes || undefined,
        warehouse_id: warehouseId || warehouses?.[0]?.id || null,
        items: valid.map((l) => ({
          item_id: l.item_id,
          qty: Number(l.qty),
          unit_price: Number(l.unit_price) || 0,
          expiry_date: l.expiry_date || undefined,
        })),
      });
      router.push(`/purchases/${id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save purchase.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex items-center gap-3">
        <Link href="/purchases" className="p-2 rounded-lg hover:bg-emerald-50 text-emerald-900">
          <ArrowLeft size={20} />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Receive Stock</h1>
          <p className="text-sm text-emerald-900/50">New purchase / goods receipt</p>
        </div>
      </div>

      <Card>
        <CardHeader title="Purchase Details" />
        <div className="px-5 pb-5 grid md:grid-cols-3 gap-4">
          <Field label="Invoice No *">
            <Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="e.g. INV-1042" />
          </Field>
          <Field label="Supplier">
            <Select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">— Walk-in / none —</option>
              {(suppliers ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Purchase Date">
            <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
          </Field>
          <Field label="Warehouse">
            <Select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)}>
              {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
          <Field label="Transport (Rs.)">
            <Input type="number" min="0" step="any" value={transport} onChange={(e) => setTransport(e.target.value)} />
          </Field>
          <Field label="Discount (Rs.)">
            <Input type="number" min="0" step="any" value={discount} onChange={(e) => setDiscount(e.target.value)} />
          </Field>
          <Field label="Amount Paid (Rs.)">
            <Input type="number" min="0" step="any" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} />
          </Field>
          <Field label="Payment Method">
            <Select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              {["cash", "bank_transfer", "cheque", "card", "other"].map((m) => (
                <option key={m} value={m}>{m.replace("_", " ")}</option>
              ))}
            </Select>
          </Field>
          <Field label="Notes">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Items"
          action={
            <Button variant="secondary" onClick={() => setLines([...lines, { item_id: "", qty: "", unit_price: "", expiry_date: "" }])}>
              <Plus size={16} /> Add Row
            </Button>
          }
        />
        <div className="px-5 pb-5 space-y-3">
          {lines.map((l, i) => {
            const item = items?.find((it) => it.id === l.item_id);
            const lineTotal = (Number(l.qty) || 0) * (Number(l.unit_price) || 0);
            return (
              <div key={i} className="grid grid-cols-12 gap-2 items-end rounded-xl border border-emerald-950/5 p-3 bg-emerald-50/30">
                <div className="col-span-12 md:col-span-5">
                  <Field label="Item">
                    <Select value={l.item_id} onChange={(e) => setLine(i, { item_id: e.target.value })}>
                      <option value="">— Select item —</option>
                      {(items ?? []).map((it) => (
                        <option key={it.id} value={it.id}>{it.name}{it.unit_code ? ` (${it.unit_code})` : ""}</option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="col-span-4 md:col-span-2">
                  <Field label={`Qty${item?.unit_code ? ` (${item.unit_code})` : ""}`}>
                    <Input type="number" min="0" step="any" value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                  </Field>
                </div>
                <div className="col-span-4 md:col-span-2">
                  <Field label="Unit Price">
                    <Input type="number" min="0" step="any" value={l.unit_price} onChange={(e) => setLine(i, { unit_price: e.target.value })} />
                  </Field>
                </div>
                <div className="col-span-3 md:col-span-2">
                  <Field label="Expiry">
                    <Input type="date" value={l.expiry_date} onChange={(e) => setLine(i, { expiry_date: e.target.value })} />
                  </Field>
                </div>
                <div className="col-span-1 flex items-center justify-between">
                  <span className="text-sm font-bold text-emerald-950 hidden md:inline">{money(lineTotal)}</span>
                  <button
                    onClick={() => setLines(lines.filter((_, idx) => idx !== i))}
                    className="p-2 rounded-lg text-red-500 hover:bg-red-50"
                    disabled={lines.length === 1}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 text-sm">
            <div className="flex justify-between gap-8"><span className="text-emerald-900/60">Subtotal</span><span className="font-semibold">{money(subtotal)}</span></div>
            <div className="flex justify-between gap-8"><span className="text-emerald-900/60">Transport</span><span className="font-semibold">{money(Number(transport))}</span></div>
            <div className="flex justify-between gap-8"><span className="text-emerald-900/60">Discount</span><span className="font-semibold">−{money(Number(discount))}</span></div>
            <div className="flex justify-between gap-8 text-base pt-2 border-t border-emerald-950/5">
              <span className="font-bold text-emerald-950">Total</span>
              <span className="font-bold text-emerald-950">{money(total)}</span>
            </div>
            <div className="flex justify-between gap-8">
              <span className="text-emerald-900/60">Paid</span><span>{money(Number(amountPaid))}</span>
            </div>
            <div className="flex justify-between gap-8">
              <span className="font-semibold text-emerald-900">Remaining</span>
              <Badge color={remaining > 0 ? "orange" : "green"}>{money(remaining)}</Badge>
            </div>
          </div>
          {error && <p className="text-sm text-red-600 font-medium">{error}</p>}
          <Button onClick={save} disabled={saving} className="px-6 py-3 text-base">
            <Save size={18} /> {saving ? "Saving…" : "Save Purchase"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
