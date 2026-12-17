"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Search } from "lucide-react";
import { db } from "@/lib/db";
import { money, fmtDate, titleCase } from "@/lib/format";
import { Badge, Button, Card, EmptyState, Input, Table } from "@/components/ui";

export default function PurchasesPage() {
  const [q, setQ] = useState("");
  const purchases = useLiveQuery(async () => {
    const rows = await db.purchases.orderBy("purchase_date").reverse().toArray();
    const suppliers = await db.suppliers.toArray();
    const supMap = new Map(suppliers.map((s) => [s.id, s.name]));
    const items = await db.purchase_items.toArray();
    const countMap = new Map<string, number>();
    items.forEach((i) => countMap.set(i.purchase_id, (countMap.get(i.purchase_id) ?? 0) + 1));
    return rows.map((p) => ({
      ...p,
      supplier_name: p.supplier_id ? supMap.get(p.supplier_id) ?? "—" : "Walk-in",
      item_count: countMap.get(p.id) ?? 0,
    }));
  }, []);

  const filtered = useMemo(() => {
    let rows = purchases ?? [];
    if (q) {
      const s = q.toLowerCase();
      rows = rows.filter(
        (p) => p.invoice_no?.toLowerCase().includes(s) || p.supplier_name?.toLowerCase().includes(s)
      );
    }
    return rows;
  }, [purchases, q]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Purchases</h1>
          <p className="text-sm text-emerald-900/50">{filtered.length} purchases</p>
        </div>
        <Link href="/purchases/new">
          <Button><Plus size={18} /> Receive Stock</Button>
        </Link>
      </div>

      <div className="relative max-w-sm">
        <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-900/40" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search invoice or supplier…" className="pl-10" />
      </div>

      <Card>
        {!filtered.length ? (
          <EmptyState
            title="No purchases yet"
            hint="Receive your first stock purchase to get started."
            action={<Link href="/purchases/new"><Button><Plus size={16} /> Receive Stock</Button></Link>}
          />
        ) : (
          <Table head={["Invoice", "Supplier", "Date", "Items", "Total", "Paid", "Balance", "Status"]}>
            {filtered.map((p) => {
              const bal = Number(p.total) - Number(p.amount_paid);
              return (
                <tr key={p.id} className="hover:bg-emerald-50/40">
                  <td className="px-4 py-3">
                    <Link href={`/purchases/${p.id}`} className="font-semibold text-emerald-950 hover:text-emerald-700">
                      {p.invoice_no}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-emerald-900/70">{p.supplier_name}</td>
                  <td className="px-4 py-3">{fmtDate(p.purchase_date)}</td>
                  <td className="px-4 py-3">{p.item_count}</td>
                  <td className="px-4 py-3 font-semibold">{money(p.total)}</td>
                  <td className="px-4 py-3">{money(p.amount_paid)}</td>
                  <td className="px-4 py-3 font-semibold text-emerald-950">{money(bal)}</td>
                  <td className="px-4 py-3">
                    <Badge color={p.status === "paid" ? "green" : p.status === "partial" ? "amber" : p.status === "cancelled" ? "red" : "orange"}>
                      {titleCase(p.status)}
                    </Badge>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </div>
  );
}
