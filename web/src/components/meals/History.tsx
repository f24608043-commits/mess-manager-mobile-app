"use client";

import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { db } from "@/lib/db";
import { api, isOnline } from "@/lib/api";
import { money, num, fmtDate, titleCase, today } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Input, Modal, Select, Table } from "@/components/ui";
import { localCompleteMeal } from "@/lib/sync";
import type { Meal } from "@/lib/types";

interface ReturnRow { item_id: string; qty: string }

export default function MealHistory({ focusMealId }: { focusMealId?: string | null }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [completing, setCompleting] = useState<Meal | null>(null);
  const [actualServings, setActualServings] = useState("");
  const [wasteQty, setWasteQty] = useState("0");
  const [wasteCost, setWasteCost] = useState("0");
  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [saving, setSaving] = useState(false);

  const meals = useLiveQuery(async () => {
    const rows = await db.meals.orderBy("meal_date").reverse().toArray();
    const plans = await db.meal_plans.toArray();
    const pmap = new Map(plans.map((p) => [p.id, p]));
    const recs = await db.recipes.toArray();
    const rmap = new Map(recs.map((r) => [r.id, r.name]));
    return rows.map((m) => ({
      ...m,
      recipe_name: m.recipe_id ? rmap.get(m.recipe_id) : null,
      plan_status: m.meal_plan_id ? pmap.get(m.meal_plan_id)?.status : null,
    }));
  }, []);

  const items = useLiveQuery(() => db.items.toArray(), []);
  const consumptions = useLiveQuery(() => db.meal_consumptions.toArray(), []);

  const filtered = useMemo(() => {
    let rows = meals ?? [];
    if (focusMealId) rows = rows.filter((m) => m.id === focusMealId);
    if (from) rows = rows.filter((m) => m.meal_date >= from);
    if (to) rows = rows.filter((m) => m.meal_date <= to);
    return rows;
  }, [meals, from, to, focusMealId]);

  function openComplete(m: Meal) {
    setCompleting(m);
    setActualServings(String(m.actual_servings ?? m.planned_servings ?? ""));
    setWasteQty(String(m.waste_qty ?? "0"));
    setWasteCost(String(m.waste_cost ?? "0"));
    const cons = (consumptions ?? []).filter((c) => c.meal_id === m.id);
    setReturns(cons.map((c) => ({ item_id: c.item_id, qty: "0" })));
  }

  async function doComplete() {
    if (!completing) return;
    setSaving(true);
    try {
      const retPayload = returns
        .filter((r) => Number(r.qty) > 0)
        .map((r) => {
          const cons = (consumptions ?? []).find(
            (c) => c.meal_id === completing.id && c.item_id === r.item_id
          );
          return { item_id: r.item_id, qty: Number(r.qty), unit_cost: cons?.unit_cost };
        });
      if (isOnline()) {
        try {
          await api(`/api/meals/${completing.id}/complete`, {
            method: "POST",
            body: {
              actual_servings: actualServings ? Number(actualServings) : null,
              returns: retPayload,
              waste_qty: Number(wasteQty) || null,
              waste_cost: Number(wasteCost) || null,
            },
          });
          // refresh via sync pull happens on next cycle; update locally too
          await localCompleteMeal(completing.id, {
            actual_servings: actualServings ? Number(actualServings) : null,
            returns: retPayload,
            waste_qty: Number(wasteQty) || null,
            waste_cost: Number(wasteCost) || null,
          });
        } catch {
          await localCompleteMeal(completing.id, {
            actual_servings: actualServings ? Number(actualServings) : null,
            returns: retPayload,
            waste_qty: Number(wasteQty) || null,
            waste_cost: Number(wasteCost) || null,
          });
        }
      } else {
        await localCompleteMeal(completing.id, {
          actual_servings: actualServings ? Number(actualServings) : null,
          returns: retPayload,
          waste_qty: Number(wasteQty) || null,
          waste_cost: Number(wasteCost) || null,
        });
      }
      setCompleting(null);
    } finally { setSaving(false); }
  }

  async function repeat(m: Meal) {
    // quick repeat: reopen prepare with same recipe & servings
    const url = `/meals?tab=prepare&recipe=${m.recipe_id ?? ""}&servings=${m.planned_servings ?? 50}&date=${today()}&type=${m.meal_type}`;
    window.location.href = url;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
      </div>
      <Card>
        {!filtered.length ? (
          <EmptyState title="No meals found" hint="Meals you prepare will appear here with their costs." />
        ) : (
          <Table head={["Date", "Meal", "Type", "Servings", "Cost", "Per Person", "Status", ""]}>
            {filtered.map((m) => {
              const served = m.actual_servings ?? m.planned_servings;
              const cpp = served && Number(served) > 0 ? Number(m.total_cost) / Number(served) : null;
              return (
                <tr key={m.id} className="hover:bg-emerald-50/40">
                  <td className="px-4 py-3 font-medium">{fmtDate(m.meal_date)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{m.name}</div>
                    {m.cook_name && <div className="text-xs text-emerald-900/40">Cook: {m.cook_name}</div>}
                  </td>
                  <td className="px-4 py-3"><Badge color="blue">{titleCase(m.meal_type)}</Badge></td>
                  <td className="px-4 py-3">{m.actual_servings ?? m.planned_servings ?? "—"}</td>
                  <td className="px-4 py-3 font-semibold">{money(m.total_cost)}</td>
                  <td className="px-4 py-3">{cpp != null ? money(cpp) : "—"}</td>
                  <td className="px-4 py-3">
                    <Badge color={m.status === "completed" ? "green" : m.status === "preparing" ? "amber" : "gray"}>
                      {titleCase(m.status)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-right space-x-1">
                    {m.status === "preparing" && (
                      <Button variant="success" className="!px-3 !py-1.5 text-xs" onClick={() => openComplete(m)}>
                        <CheckCircle2 size={14} /> Complete
                      </Button>
                    )}
                    <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => repeat(m)}>
                      <RotateCcw size={14} /> Repeat
                    </Button>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <Modal open={!!completing} onClose={() => setCompleting(null)} title={`Complete Meal: ${completing?.name ?? ""}`} wide>
        {completing && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Field label="Actual Servings">
                <Input type="number" min="0" value={actualServings} onChange={(e) => setActualServings(e.target.value)} />
              </Field>
              <Field label="Waste Qty"><Input type="number" min="0" step="any" value={wasteQty} onChange={(e) => setWasteQty(e.target.value)} /></Field>
              <Field label="Waste Cost (Rs.)"><Input type="number" min="0" step="any" value={wasteCost} onChange={(e) => setWasteCost(e.target.value)} /></Field>
              <div className="rounded-xl bg-emerald-50 p-3 self-end">
                <div className="text-xs text-emerald-900/50">Meal cost</div>
                <div className="font-bold text-emerald-950">{money(completing.total_cost)}</div>
              </div>
            </div>

            <div>
              <div className="text-sm font-semibold text-emerald-950 mb-2">Returned ingredients (unused qty back to stock)</div>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {returns.map((r, i) => {
                  const cons = (consumptions ?? []).find((c) => c.meal_id === completing.id && c.item_id === r.item_id);
                  const it = items?.find((x) => x.id === r.item_id);
                  const u = it?.unit_id ? null : null;
                  void u;
                  return (
                    <div key={r.item_id} className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-7 text-sm font-medium">{cons?.item_name ?? it?.name ?? r.item_id}</div>
                      <div className="col-span-4">
                        <Input type="number" min="0" step="any" placeholder="0" value={r.qty}
                          onChange={(e) => setReturns(returns.map((x, xi) => xi === i ? { ...x, qty: e.target.value } : x))} />
                      </div>
                      <div className="col-span-1 text-xs text-emerald-900/40">issued {num(cons?.qty)}</div>
                    </div>
                  );
                })}
                {!returns.length && <p className="text-sm text-emerald-900/50">No ingredient records.</p>}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCompleting(null)}>Cancel</Button>
              <Button onClick={doComplete} disabled={saving}>{saving ? "Saving…" : "Mark Completed"}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
