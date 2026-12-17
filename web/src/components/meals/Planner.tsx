"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Plus } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate, titleCase, num } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCreateMealPlan } from "@/lib/sync";
import { today } from "@/lib/format";

export default function MealPlanner() {
  const [showAdd, setShowAdd] = useState(false);
  const [dateFilter, setDateFilter] = useState("");
  const [form, setForm] = useState({ meal_date: today(), meal_type: "lunch", planned_servings: "", recipe_id: "", custom_name: "" });
  const [saving, setSaving] = useState(false);

  const plans = useLiveQuery(async () => {
    const rows = await db.meal_plans.orderBy("meal_date").reverse().toArray();
    const recipes = await db.recipes.toArray();
    const rmap = new Map(recipes.map((r) => [r.id, r.name]));
    return rows.map((p) => ({ ...p, recipe_name: p.recipe_id ? rmap.get(p.recipe_id) : null }));
  }, []);
  const recipes = useLiveQuery(() => db.recipes.filter((r) => r.is_active !== false).toArray(), []);

  const filtered = useMemo(
    () => (plans ?? []).filter((p) => !dateFilter || p.meal_date === dateFilter),
    [plans, dateFilter]
  );

  async function save() {
    setSaving(true);
    try {
      await localCreateMealPlan({
        meal_date: form.meal_date,
        meal_type: form.meal_type,
        planned_servings: form.planned_servings ? Number(form.planned_servings) : null,
        recipe_id: form.recipe_id || null,
        custom_name: form.custom_name || null,
      });
      setShowAdd(false);
      setForm({ meal_date: today(), meal_type: "lunch", planned_servings: "", recipe_id: "", custom_name: "" });
    } finally { setSaving(false); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="w-44" />
        <Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Plan</Button>
      </div>
      <Card>
        {!filtered.length ? (
          <EmptyState title="No meal plans" hint="Plan upcoming meals so cooks know what to prepare." action={<Button onClick={() => setShowAdd(true)}><Plus size={16} /> Add Plan</Button>} />
        ) : (
          <Table head={["Date", "Meal", "Recipe / Name", "Servings", "Status"]}>
            {filtered.map((p) => (
              <tr key={p.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3 font-medium">{fmtDate(p.meal_date)}</td>
                <td className="px-4 py-3"><Badge color="blue">{titleCase(p.meal_type)}</Badge></td>
                <td className="px-4 py-3">{p.recipe_name ?? p.custom_name ?? "—"}</td>
                <td className="px-4 py-3">{p.planned_servings ?? "—"}</td>
                <td className="px-4 py-3"><Badge color={p.status === "completed" ? "green" : p.status === "preparing" ? "amber" : "gray"}>{titleCase(p.status)}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Add Meal Plan">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Date *"><Input type="date" value={form.meal_date} onChange={(e) => setForm({ ...form, meal_date: e.target.value })} /></Field>
            <Field label="Meal Type">
              <Select value={form.meal_type} onChange={(e) => setForm({ ...form, meal_type: e.target.value })}>
                {["breakfast", "lunch", "dinner", "tea", "snack", "event", "custom"].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Recipe">
            <Select value={form.recipe_id} onChange={(e) => setForm({ ...form, recipe_id: e.target.value })}>
              <option value="">— Custom / no recipe —</option>
              {(recipes ?? []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          </Field>
          {!form.recipe_id && (
            <Field label="Meal Name"><Input value={form.custom_name} onChange={(e) => setForm({ ...form, custom_name: e.target.value })} placeholder="e.g. Chicken Biryani" /></Field>
          )}
          <Field label="Planned Servings"><Input type="number" min="0" value={form.planned_servings} onChange={(e) => setForm({ ...form, planned_servings: e.target.value })} /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button onClick={save} disabled={saving || !form.meal_date}>{saving ? "Saving…" : "Save Plan"}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
