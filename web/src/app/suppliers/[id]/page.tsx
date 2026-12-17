"use client";

import { use } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowLeft, Banknote } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate, money, num, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Modal, Field, Input, Select } from "@/components/ui";
import { localCreatePayment } from "@/lib/sync";
import { useState } from "react";

export default function SupplierDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [showPay, setShowPay] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [saving, setSaving] = useState(false);

  const data = useLiveQuery(async () => {
    const s = await db.suppliers.get(id);
    if (!s) return null;
    const purchases = (await db.purchases.toArray()).filter((p) => p.supplier_id === id && p.status !== "cancelled")
      .sort((a, b) => String(b.purchase_date).localeCompare(String(a.purchase_date)));
    const payments = (await db.supplier_payments.toArray()).filter((p) => p.supplier_id === id)
      .sort((a, b) => String(b.paid_at ?? b.created_at).localeCompare(String(a.paid_at ?? a.created_at)));
    // price history: latest unit_price per item across purchase_items
    const items = await db.purchase_items.toArray();
    const allPurchases = await db.purchases.toArray();
    const pMap = new Map(allPurchases.map((p) => [p.id, p]));
    const allItems = await db.items.toArray();
    const iMap = new Map(allItems.map((i) => [i.id, i.name]));
    const priceRows = items
      .map((pi) => {
        const p = pMap.get(pi.purchase_id);
        if (!p || p.supplier_id !== id || p.status === "cancelled") return null;
        return { ...pi, purchase_date: p.purchase_date, invoice_no: p.invoice_no, item_name: iMap.get(pi.item_id) };
      })
      .filter(Boolean)
      .sort((a: any, b: any) => String(b.purchase_date).localeCompare(String(a.purchase_date)));
    return { supplier: s, purchases, payments, priceRows };
  }, [id]);

  if (data === undefined) return <div className="text-emerald-900/50">Loading…</div>;
  if (!data) return <EmptyState title="Supplier not found" action={<Link href="/suppliers"><Button variant="secondary">Back</Button></Link>} />;

  const { supplier: s, purchases, payments, priceRows } = data;
  const purchased = purchases.reduce((x, p) => x + Number(p.total ?? 0), 0);
  const paidOnPurchases = purchases.reduce((x, p) => x + Number(p.amount_paid ?? 0), 0);
  const standalonePaid = payments.filter((p) => !p.purchase_id).reduce((x, p) => x + Number(p.amount ?? 0), 0);
  const balance = purchased - paidOnPurchases - standalonePaid;

  async function pay() {
    const amt = Number(amount);
    if (!(amt > 0)) return;
    setSaving(true);
    try {
      await localCreatePayment({ supplier_id: s.id, amount: amt, method });
      setShowPay(false); setAmount("");
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-5">
      <Link href="/suppliers" className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 hover:text-emerald-800">
        <ArrowLeft size={16} /> Back to Suppliers
      </Link>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-emerald-950">{s.name}</h1>
            <p className="text-emerald-900/50 text-sm">{s.phone ?? ""} {s.address ? `· ${s.address}` : ""}</p>
          </div>
          <Button variant="secondary" onClick={() => setShowPay(true)}><Banknote size={16} /> Record Payment</Button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-5">
          {[["Total Purchased", money(purchased)], ["Paid", money(paidOnPurchases + standalonePaid)], ["Balance", money(balance)], ["Purchases", String(purchases.length)]].map(([l, v]) => (
            <div key={l} className="rounded-xl bg-emerald-50/60 p-4">
              <div className="text-xs font-semibold uppercase text-emerald-900/50">{l}</div>
              <div className="text-lg font-bold text-emerald-950">{v}</div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader title="Purchases" />
          {!purchases.length ? <p className="px-5 pb-5 text-sm text-emerald-900/50">No purchases.</p> : (
            <div className="px-5 pb-5 space-y-2 max-h-96 overflow-y-auto">
              {purchases.map((p) => (
                <Link key={p.id} href={`/purchases/${p.id}`} className="flex justify-between items-center rounded-xl border border-emerald-950/5 px-4 py-3 hover:bg-emerald-50/50">
                  <div>
                    <div className="font-semibold text-sm">{p.invoice_no}</div>
                    <div className="text-xs text-emerald-900/50">{fmtDate(p.purchase_date)}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold">{money(p.total)}</div>
                    <Badge color={p.status === "paid" ? "green" : p.status === "partial" ? "amber" : "orange"}>{titleCase(p.status)}</Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Payments" />
          {!payments.length ? <p className="px-5 pb-5 text-sm text-emerald-900/50">No payments.</p> : (
            <div className="px-5 pb-5 space-y-2 max-h-96 overflow-y-auto">
              {payments.map((p) => (
                <div key={p.id} className="flex justify-between items-center rounded-xl border border-emerald-950/5 px-4 py-3">
                  <div>
                    <div className="font-semibold text-sm">{money(p.amount)}</div>
                    <div className="text-xs text-emerald-900/50">{titleCase(p.method)} · {fmtDate(p.paid_at?.slice(0, 10) ?? p.created_at?.slice(0, 10))}</div>
                  </div>
                  <Badge color="gray">{p.purchase_id ? "purchase" : "advance"}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Price History" subtitle="Recent purchase prices for items bought from this supplier" />
        {!priceRows.length ? <p className="px-5 pb-5 text-sm text-emerald-900/50">No price history.</p> : (
          <div className="px-5 pb-5 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-emerald-900/50 border-b border-emerald-950/5">
                <th className="py-2 pr-4">Date</th><th className="py-2 pr-4">Invoice</th><th className="py-2 pr-4">Item</th><th className="py-2 pr-4">Qty</th><th className="py-2">Unit Price</th>
              </tr></thead>
              <tbody className="divide-y divide-emerald-950/5">
                {priceRows.slice(0, 50).map((r: any) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4">{fmtDate(r.purchase_date)}</td>
                    <td className="py-2.5 pr-4 font-medium">{r.invoice_no}</td>
                    <td className="py-2.5 pr-4">{r.item_name}</td>
                    <td className="py-2.5 pr-4">{num(r.qty)}</td>
                    <td className="py-2.5 font-semibold">{money(r.unit_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={showPay} onClose={() => setShowPay(false)} title={`Pay ${s.name}`}>
        <div className="space-y-4">
          <Field label="Amount (Rs.)"><Input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Method">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {["cash", "bank_transfer", "cheque", "card", "other"].map((m) => <option key={m} value={m}>{titleCase(m)}</option>)}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowPay(false)}>Cancel</Button>
            <Button onClick={pay} disabled={saving || !(Number(amount) > 0)}>{saving ? "Saving…" : "Record"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
