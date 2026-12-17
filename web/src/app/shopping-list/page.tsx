"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ShoppingCart, Download } from "lucide-react";
import { api, isOnline } from "@/lib/api";
import { db, itemsWithStock } from "@/lib/db";
import { money, num } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Table } from "@/components/ui";
import type { ShoppingListRow } from "@/lib/types";

export default function ShoppingListPage() {
  const [rows, setRows] = useState<ShoppingListRow[] | null>(null);
  const [source, setSource] = useState<"server" | "local">("local");
  const items = useLiveQuery(() => itemsWithStock(), []);
  const purchases = useLiveQuery(() => db.purchase_items.toArray(), []);
  const purchaseRows = useLiveQuery(() => db.purchases.toArray(), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (isOnline()) {
        try {
          const r = await api<ShoppingListRow[]>("/api/stock/shopping-list");
          if (!cancelled) { setRows(r); setSource("server"); return; }
        } catch { /* fallback */ }
      }
      // local fallback: items below min stock with suggested buy qty = min*2 - qty
      const list = (items ?? [])
        .filter((i) => Number(i.qty ?? 0) <= Number(i.min_stock ?? 0))
        .map((i) => {
          // last price from most recent purchase_items for this item
          const purIds = new Set((purchaseRows ?? []).map((p) => p.id));
          const his = (purchases ?? [])
            .filter((p) => p.purchase_id && purIds.has(p.purchase_id))
            .filter((p) => p.item_id === i.id)
            .sort((a, b) => String(b.id).localeCompare(String(a.id)));
          const last = his[0];
          const buy = Math.max(0, Number(i.min_stock ?? 0) * 2 - Number(i.qty ?? 0));
          return {
            item_id: i.id, name: i.name, name_ur: i.name_ur,
            unit_code: i.unit_code, qty: Number(i.qty ?? 0),
            min_stock: Number(i.min_stock ?? 0), buy_qty: buy,
            last_price: last ? Number(last.unit_price) : null,
            est_cost: last ? buy * Number(last.unit_price) : null,
          };
        });
      if (!cancelled) { setRows(list); setSource("local"); }
    })();
    return () => { cancelled = true; };
  }, [items, purchases, purchaseRows]);

  const totalEst = (rows ?? []).reduce((s, r) => s + Number(r.est_cost ?? 0), 0);

  function exportCsv() {
    const header = "Item,Qty,Min Stock,Buy Qty,Last Price,Est Cost\n";
    const body = (rows ?? []).map((r) =>
      [r.name, r.qty, r.min_stock, r.buy_qty, r.last_price, r.est_cost].join(",")
    ).join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "shopping-list.csv";
    a.click();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Shopping List</h1>
          <p className="text-sm text-emerald-900/50">
            Suggested purchases {source === "local" && <span className="text-amber-600 font-semibold">(offline estimate)</span>}
          </p>
        </div>
        <Button variant="secondary" onClick={exportCsv} disabled={!rows?.length}>
          <Download size={16} /> Export CSV
        </Button>
      </div>

      <Card>
        {!rows?.length ? (
          <EmptyState title="Nothing to buy" hint="All items are above their minimum stock levels." />
        ) : (
          <>
            <Table head={["Item", "Current Qty", "Min Stock", "Buy Qty", "Last Price", "Est. Cost"]}>
              {rows.map((r) => (
                <tr key={r.item_id} className="hover:bg-emerald-50/40">
                  <td className="px-4 py-3">
                    <div className="font-semibold">{r.name}</div>
                    {r.name_ur && <div className="text-xs text-emerald-900/40">{r.name_ur}</div>}
                  </td>
                  <td className="px-4 py-3">{num(r.qty)} {r.unit_code ?? ""}</td>
                  <td className="px-4 py-3">{num(r.min_stock)}</td>
                  <td className="px-4 py-3 font-bold text-emerald-950">{num(r.buy_qty)} {r.unit_code ?? ""}</td>
                  <td className="px-4 py-3">{r.last_price != null ? money(r.last_price) : "—"}</td>
                  <td className="px-4 py-3 font-semibold">{r.est_cost != null ? money(r.est_cost) : "—"}</td>
                </tr>
              ))}
            </Table>
            <div className="px-5 py-4 border-t border-emerald-950/5 flex justify-between items-center">
              <span className="text-sm text-emerald-900/60">Estimated total</span>
              <span className="text-lg font-bold text-emerald-950">{money(totalEst)}</span>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
