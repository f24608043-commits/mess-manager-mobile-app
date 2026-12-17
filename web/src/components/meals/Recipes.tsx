"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus, Trash2 } from "lucide-react";
import { db, itemsWithStock } from "@/lib/db";
import { num, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateRecipe } from "@/lib/sync";

interface IngRow { item_id: string; qty: string }

export default function Recipes() {
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: "", name_ur: "", meal_type: "lunch", base_servings: "1", notes: "" });
  const [ings, setIngs] = useState<IngRow[]>([{ item_id: "", qty: "" }]);
  const [saving, setSaving] = useState(false);

  const recipes = useLiveQuery(async () => {
    const recs = await db.recipes.toArray();
    const ings = await db.recipe_ingredients.toArray();
    const items = await itemsWithStock();
    const iMap = new Map(items.map((i) => [i.id, i]));
    return recs.map((r) => ({
      ...r,
      ingredients: ings.filter((g) => g.recipe_id === r.id).map((g) => ({
        ...g, item_name: iMap.get(g.item_id)?.name, unit_code: iMap.get(g.item_id)?.unit_code,
      })),
    }));
  }, []);
  const items = useLiveQuery(() => itemsWithStock(), []);

  const sorted = useMemo(() => (recipes ?? []).sort((a, b) => a.name.localeCompare(b.name)), [recipes]);

  function setIng(i: number, patch: Partial<IngRow>) {
    setIngs((r) => r.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));
  }

  async function save() {
    const valid = ings.filter((g) => g.item_id && Number(g.qty) > 0);
    if (!form.name.trim() || !valid.length) return;
    setSaving(true);
    try {
      await localCreateRecipe({
        name: form.name.trim(), name_ur: form.name_ur || undefined,
        meal_type: form.meal_type, base_servings: Number(form.base_servings) || 1,
        notes: form.notes || undefined,
        ingredients: valid.map((g) => ({ item_id: g.item_id, qty: Number(g.qty) })),
      });
      setShowAdd(false);
      setForm({ name: "", name_ur: "", meal_type: "lunch", base_servings: "1", notes: "" });
      setIngs([{ item_id: "", qty: "" }]);
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Recipe</Button>
      </div>
      {!sorted.length ? (
        <Card><EmptyState title="No recipes yet" hint="Create a recipe to standardise meals and calculate ingredient costs." action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> New Recipe</Button>} /></Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {sorted.map((r) => (
            <Card key={r.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-emerald-950">{r.name}</h3>
                  {r.name_ur && <p className="text-xs text-emerald-900/40">{r.name_ur}</p>}
                </div>
                <div className="flex gap-1.5">
                  {r.meal_type && <Badge color="blue">{titleCase(r.meal_type)}</Badge>}
                  <Badge color="gray">{num(r.base_servings, 0)} servings</Badge>
                </div>
              </div>
              <div className="mt-3 space-y-1">
                {(r.ingredients ?? []).map((g) => (
                  <div key={g.id ?? g.item_id} className="flex justify-between text-sm">
                    <span className="text-emerald-900/80">{g.item_name ?? g.item_id}</span>
                    <span className="font-semibold text-emerald-950">{num(g.qty)} {g.unit_code ?? ""}</span>
                  </div>
                ))}
                {!(r.ingredients ?? []).length && <p className="text-sm text-emerald-900/40">No ingredients.</p>}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="New Recipe" wide>
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Field label="Name *"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Name (Urdu)"><Input value={form.name_ur} onChange={(e) => setForm({ ...form, name_ur: e.target.value })} /></Field>
            <Field label="Meal Type">
              <Select value={form.meal_type} onChange={(e) => setForm({ ...form, meal_type: e.target.value })}>
                {["breakfast", "lunch", "dinner", "tea", "snack", "event", "custom"].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
              </Select>
            </Field>
            <Field label="Base Servings"><Input type="number" min="1" value={form.base_servings} onChange={(e) => setForm({ ...form, base_servings: e.target.value })} /></Field>
          </div>
          <Field label="Notes"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-emerald-950">Ingredients (qty for {form.base_servings || 1} servings)</span>
              <Button variant="secondary" onClick={() => setIngs([...ings, { item_id: "", qty: "" }])}><Plus size={14} /> Add</Button>
            </div>
            <div className="space-y-2">
              {ings.map((g, i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-8">
                    <Select value={g.item_id} onChange={(e) => setIng(i, { item_id: e.target.value })}>
                      <option value="">— Select item —</option>
                      {(items ?? []).map((it) => <option key={it.id} value={it.id}>{it.name}{it.unit_code ? ` (${it.unit_code})` : ""}</option>)}
                    </Select>
                  </div>
                  <div className="col-span-3">
                    <Input type="number" min="0" step="any" placeholder="Qty" value={g.qty} onChange={(e) => setIng(i, { qty: e.target.value })} />
                  </div>
                  <div className="col-span-1">
                    <button onClick={() => setIngs(ings.filter((_, x) => x !== i))} className="p-2 rounded-lg text-red-500 hover:bg-red-50" disabled={ings.length === 1}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !form.name.trim()}>{saving ? "Saving…" : "Save Recipe"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
