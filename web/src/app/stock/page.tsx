"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Search, Package } from "lucide-react";
import { db, itemsWithStock } from "@/lib/db";
import { money, num } from "@/lib/format";
import { Button, Card, EmptyState, Input, StockBadge, Badge, Table, Modal, Field, Select } from "@/components/ui";
import { localCreateItem } from "@/lib/sync";

export default function StockPage() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", name_ur: "", category_id: "", unit_id: "", min_stock: "", storage_location: "" });
  const [saving, setSaving] = useState(false);

  const items = useLiveQuery(() => itemsWithStock(), []);
  const categories = useLiveQuery(() => db.categories.where("type").equals("item").toArray(), []);
  const units = useLiveQuery(() => db.units.toArray(), []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);

  const filtered = useMemo(() => {
    let rows = items ?? [];
    if (cat !== "all") rows = rows.filter((i) => i.category_id === cat);
    if (q) {
      const s = q.toLowerCase();
      rows = rows.filter(
        (i) =>
          i.name?.toLowerCase().includes(s) ||
          i.name_ur?.includes(q) ||
          i.category_name?.toLowerCase().includes(s)
      );
    }
    return rows;
  }, [items, q, cat]);

  const totalValue = filtered.reduce((s, i) => s + Number(i.stock_value ?? 0), 0);

  async function saveItem() {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      await localCreateItem({
        name: form.name.trim(),
        name_ur: form.name_ur || undefined,
        category_id: form.category_id || null,
        unit_id: form.unit_id || null,
        min_stock: Number(form.min_stock) || 0,
        storage_location: form.storage_location || undefined,
        warehouse_id: warehouses?.[0]?.id ?? null,
      });
      setShowAdd(false);
      setForm({ name: "", name_ur: "", category_id: "", unit_id: "", min_stock: "", storage_location: "" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Stock</h1>
          <p className="text-sm text-emerald-900/50">
            {filtered.length} items · total value {money(totalValue)}
          </p>
        </div>
        <Button onClick={() => setShowAdd(true)}>
          <Plus size={18} /> Add Item
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-56">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-900/40" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search items…"
            className="pl-10"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setCat("all")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${cat === "all" ? "bg-emerald-700 text-white" : "bg-white border border-emerald-900/10 text-emerald-900/60 hover:bg-emerald-50"}`}
          >
            All
          </button>
          {(categories ?? []).map((c) => (
            <button
              key={c.id}
              onClick={() => setCat(c.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${cat === c.id ? "bg-emerald-700 text-white" : "bg-white border border-emerald-900/10 text-emerald-900/60 hover:bg-emerald-50"}`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      <Card>
        {!filtered.length ? (
          <EmptyState
            title="No items found"
            hint="Add your first stock item or adjust your search."
            action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Item</Button>}
          />
        ) : (
          <Table head={["Item", "Category", "Qty", "Avg Cost", "Stock Value", "Status", ""]}>
            {filtered.map((i) => (
              <tr key={i.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3">
                  <Link href={`/stock/${i.id}`} className="font-semibold text-emerald-950 hover:text-emerald-700">
                    {i.name}
                  </Link>
                  {i.name_ur && <div className="text-xs text-emerald-900/40">{i.name_ur}</div>}
                </td>
                <td className="px-4 py-3 text-emerald-900/70">{i.category_name ?? "—"}</td>
                <td className="px-4 py-3 font-semibold text-emerald-950">
                  {num(i.qty)} <span className="text-xs font-normal text-emerald-900/50">{i.unit_code ?? ""}</span>
                </td>
                <td className="px-4 py-3">{money(i.avg_cost)}</td>
                <td className="px-4 py-3 font-semibold">{money(i.stock_value)}</td>
                <td className="px-4 py-3">
                  <StockBadge qty={Number(i.qty ?? 0)} minStock={Number(i.min_stock ?? 0)} />
                </td>
                <td className="px-4 py-3 text-right">
                  <Link href={`/stock/${i.id}`} className="text-emerald-700 text-sm font-semibold hover:underline">
                    Details
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add Item">
        <div className="space-y-4">
          <Field label="Name (English) *">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Basmati Rice" />
          </Field>
          <Field label="Name (Urdu)">
            <Input value={form.name_ur} onChange={(e) => setForm({ ...form, name_ur: e.target.value })} placeholder="e.g. باسمتی چاول" />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Category">
              <Select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
                <option value="">— None —</option>
                {(categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Unit">
              <Select value={form.unit_id} onChange={(e) => setForm({ ...form, unit_id: e.target.value })}>
                <option value="">— None —</option>
                {(units ?? []).map((u) => <option key={u.id} value={u.id}>{u.name} ({u.code})</option>)}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Min Stock">
              <Input type="number" min="0" step="any" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} />
            </Field>
            <Field label="Storage Location">
              <Input value={form.storage_location} onChange={(e) => setForm({ ...form, storage_location: e.target.value })} placeholder="e.g. Rack A-2" />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={saveItem} disabled={saving || !form.name.trim()}>
              {saving ? "Saving…" : "Save Item"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
