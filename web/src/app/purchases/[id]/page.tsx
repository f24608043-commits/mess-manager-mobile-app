"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Banknote } from "lucide-react";
import { db } from "@/lib/db";
import { money, fmtDate, titleCase, num } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreatePayment } from "@/lib/sync";

export default function PurchaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [showPay, setShowPay] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [saving, setSaving] = useState(false);

  const data = useLiveQuery(async () => {
    const p = await db.purchases.get(id);
    if (!p) return null;
    const supplier = p.supplier_id ? await db.suppliers.get(p.supplier_id) : null;
    const lines = await db.purchase_items.where("purchase_id").equals(id).toArray();
    const itemRows = await Promise.all(lines.map(async (l) => {
      const it = await db.items.get(l.item_id);
      const u = l.unit_id ? await db.units.get(l.unit_id) : it?.unit_id ? await db.units.get(it.unit_id) : null;
      return { ...l, item_name: it?.name ?? "—", unit_code: u?.code };
    }));
    const payments = (await db.supplier_payments.toArray()).filter((x) => x.purchase_id === id);
    return { purchase: { ...p, supplier_name: supplier?.name ?? "Walk-in" }, items: itemRows, payments };
  }, [id]);

  if (data === undefined) return <div className="text-emerald-900/50">Loading…</div>;
  if (!data) return <EmptyState title="Purchase not found" action={<Link href="/purchases"><Button variant="secondary">Back</Button></Link>} />;

  const { purchase: p, items, payments } = data;
  const balance = Number(p.total) - Number(p.amount_paid);

  async function recordPayment() {
    const amt = Number(amount);
    if (!(amt > 0) || !p.supplier_id) return;
    setSaving(true);
    try {
      await localCreatePayment({
        supplier_id: p.supplier_id,
        purchase_id: p.id,
        amount: amt,
        method,
      });
      setShowPay(false); setAmount("");
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5 max-w-4xl">
      <Link href="/purchases" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-800">
        <ArrowLeft size={16} /> Back to Purchases
      </Link>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-emerald-950">Invoice {p.invoice_no}</h1>
            <p className="text-emerald-900/50 text-sm">
              {p.supplier_name} · {fmtDate(p.purchase_date)}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Badge color={p.status === "paid" ? "green" : p.status === "partial" ? "amber" : "orange"}>
              {titleCase(p.status)}
            </Badge>
            {balance > 0 && p.supplier_id && (
              <Button variant="secondary" onClick={() => { setAmount(String(balance)); setShowPay(true); }}>
                <Banknote size={16} /> Record Payment
              </Button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mt-5">
          {[
            ["Subtotal", money(p.subtotal)],
            ["Transport", money(p.transport)],
            ["Discount", money(p.discount)],
            ["Total", money(p.total)],
            ["Balance", money(balance)],
          ].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-emerald-50/60 p-3.5">
              <div className="text-xs font-semibold uppercase text-emerald-900/50">{l}</div>
              <div className="text-lg font-bold text-emerald-950">{v}</div>
            </div>
          ))}
        </div>
        {p.notes && <p className="text-sm text-emerald-900/60 mt-4">Notes: {p.notes}</p>}
      </Card>

      <Card>
        <CardHeader title="Items" />
        <Table head={["Item", "Qty", "Unit Price", "Total"]}>
          {items.map((l) => (
            <tr key={l.id}>
              <td className="px-4 py-3 font-medium">{l.item_name} {l.unit_code ? <span className="text-xs text-emerald-900/50">({l.unit_code})</span> : null}</td>
              <td className="px-4 py-3">{num(l.qty)}</td>
              <td className="px-4 py-3">{money(l.unit_price)}</td>
              <td className="px-4 py-3 font-semibold">{money(l.total)}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card>
        <CardHeader title="Payments" />
        {!payments.length ? (
          <p className="px-5 pb-5 text-sm text-emerald-900/50">No payments recorded.</p>
        ) : (
          <Table head={["Amount", "Method", "Date", "Note"]}>
            {payments.map((pay) => (
              <tr key={pay.id}>
                <td className="px-4 py-3 font-semibold text-emerald-950">{money(pay.amount)}</td>
                <td className="px-4 py-3">{titleCase(pay.method)}</td>
                <td className="px-4 py-3">{fmtDate(pay.paid_at?.slice(0, 10) ?? pay.created_at?.slice(0, 10))}</td>
                <td className="px-4 py-3 text-emerald-900/60">{pay.note ?? "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showPay} onClose={() => setShowPay(false)} title="Record Payment">
        <div className="space-y-4">
          <Field label="Amount (Rs.)">
            <Input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {["cash", "bank_transfer", "cheque", "card", "other"].map((m) => (
                <option key={m} value={m}>{m.replace("_", " ")}</option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowPay(false)}>Cancel</Button>
            <Button onClick={recordPayment} disabled={saving || !(Number(amount) > 0)}>
              {saving ? "Saving…" : "Record"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
