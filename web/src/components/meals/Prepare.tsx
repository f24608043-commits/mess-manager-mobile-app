"use client";

import { useMemo, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ChefHat, Calculator } from "lucide-react";
import { db } from "@/lib/db";
import { api, isOnline } from "@/lib/api";
import { money, num, today, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, Field, Input, Select, Table } from "@/components/ui";
import { localIssueMeal } from "@/lib/sync";
import type { CalcMealResult } from "@/lib/types";

interface CalcLine {
  item_id: string; name: string; name_ur?: string | null;
  unit_code?: string; required: number; available: number;
  unit_cost: number; cost: number; enough: boolean; short_by: number;
}

export default function PrepareMeal() {
  const params = useSearchParams();
  const [recipeId, setRecipeId] = useState(params.get("recipe") ?? "");
  const [servings, setServings] = useState(params.get("servings") ?? "50");
  const [mealName, setMealName] = useState("");
  const [mealDate, setMealDate] = useState(params.get("date") ?? today());
  const [mealType, setMealType] = useState(params.get("type") ?? "lunch");
  const [cookName, setCookName] = useState("");
  const [cookingExpense, setCookingExpense] = useState("0");
  const [warehouseId, setWarehouseId] = useState("");
  const [calc, setCalc] = useState<CalcMealResult | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [issuing, setIssuing] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const recipes = useLiveQuery(async () => {
    const recs = (await db.recipes.toArray()).filter((r) => r.is_active !== false);
    const ings = await db.recipe_ingredients.toArray();
    return recs.map((r) => ({ ...r, ingredient_count: ings.filter((g) => g.recipe_id === r.id).length }));
  }, []);
  const warehouses = useLiveQuery(() => db.warehouses.toArray(), []);
  const items = useLiveQuery(() => db.items.toArray(), []);
  const units = useLiveQuery(() => db.units.toArray(), []);
  const balances = useLiveQuery(() => db.stock_balances.toArray(), []);

  const selectedRecipe = useMemo(() => recipes?.find((r) => r.id === recipeId), [recipes, recipeId]);

  async function calculate() {
    if (!recipeId || !(Number(servings) > 0)) return;
    setCalculating(true); setCalc(null); setDoneMsg(null);
    try {
      if (isOnline()) {
        const res = await api<CalcMealResult>("/api/meals/calculate", {
          method: "POST",
          body: { recipe_id: recipeId, servings: Number(servings), warehouse_id: warehouseId || undefined },
        });
        setCalc(res);
      } else {
        // offline: compute locally from Dexie
        setCalc(await localCalc());
      }
    } catch (e) {
      // server unreachable → local calc
      try { setCalc(await localCalc()); } catch { /* ignore */ }
      void e;
    } finally { setCalculating(false); }
  }

  async function localCalc(): Promise<CalcMealResult | null> {
    if (!selectedRecipe) return null;
    const ings = (await db.recipe_ingredients.where("recipe_id").equals(recipeId).toArray());
    const scale = Number(servings) / Number(selectedRecipe.base_servings || 1);
    const lines: CalcLine[] = [];
    let total = 0, allOk = true;
    for (const g of ings) {
      const it = items?.find((i) => i.id === g.item_id);
      const unit = units?.find((u) => u.id === it?.unit_id);
      const bals = (balances ?? []).filter((b) => b.item_id === g.item_id && (!warehouseId || b.warehouse_id === warehouseId));
      const available = bals.reduce((s, b) => s + Number(b.qty ?? 0), 0);
      const avg = available > 0 ? bals.reduce((s, b) => s + Number(b.qty ?? 0) * Number(b.avg_cost ?? 0), 0) / available : 0;
      const required = Math.round(Number(g.qty) * scale * 10000) / 10000;
      const cost = Math.round(required * avg * 100) / 100;
      total += cost;
      const enough = available + 1e-9 >= required;
      if (!enough) allOk = false;
      lines.push({
        item_id: g.item_id, name: it?.name ?? g.item_id, name_ur: it?.name_ur,
        unit_code: unit?.code, required, available,
        unit_cost: avg, cost, enough,
        short_by: enough ? 0 : Math.round((required - available) * 10000) / 10000,
      });
    }
    return {
      recipe: { id: selectedRecipe.id, name: selectedRecipe.name, name_ur: selectedRecipe.name_ur, meal_type: selectedRecipe.meal_type, base_servings: selectedRecipe.base_servings },
      servings: Number(servings), scale,
      ingredients: lines,
      estimated_cost: Math.round(total * 100) / 100,
      cost_per_person: Number(servings) > 0 ? Math.round((total / Number(servings)) * 100) / 100 : 0,
      all_available: allOk,
    };
  }

  async function issue() {
    if (!calc || !recipeId) return;
    setIssuing(true);
    try {
      await localIssueMeal({
        name: mealName.trim() || calc.recipe.name,
        meal_date: mealDate,
        meal_type: mealType,
        planned_servings: Number(servings) || null,
        recipe_id: recipeId,
        warehouse_id: warehouseId || warehouses?.[0]?.id || null,
        cook_name: cookName || undefined,
        cooking_expense: Number(cookingExpense) || 0,
        ingredients: calc.ingredients.map((i) => ({ item_id: i.item_id, qty: i.required })),
      });
      setDoneMsg(`Meal "${mealName.trim() || calc.recipe.name}" issued — stock deducted.`);
      setCalc(null);
    } finally { setIssuing(false); }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Prepare Meal" subtitle="Scale a recipe, check stock availability, then issue ingredients." />
        <div className="px-5 pb-5 grid md:grid-cols-3 gap-4">
          <Field label="Recipe *">
            <Select value={recipeId} onChange={(e) => { setRecipeId(e.target.value); setCalc(null); }}>
              <option value="">— Select recipe —</option>
              {(recipes ?? []).map((r) => <option key={r.id} value={r.id}>{r.name} ({num(r.base_servings, 0)} srv)</option>)}
            </Select>
          </Field>
          <Field label="Servings *"><Input type="number" min="1" value={servings} onChange={(e) => setServings(e.target.value)} /></Field>
          <Field label="Warehouse">
            <Select value={warehouseId} onChange={(e) => { setWarehouseId(e.target.value); setCalc(null); }}>
              <option value="">— All warehouses —</option>
              {(warehouses ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          </Field>
          <Field label="Meal Name"><Input value={mealName} onChange={(e) => setMealName(e.target.value)} placeholder={selectedRecipe?.name ?? "Defaults to recipe name"} /></Field>
          <Field label="Meal Date"><Input type="date" value={mealDate} onChange={(e) => setMealDate(e.target.value)} /></Field>
          <Field label="Meal Type">
            <Select value={mealType} onChange={(e) => setMealType(e.target.value)}>
              {["breakfast", "lunch", "dinner", "tea", "snack", "event", "custom"].map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}
            </Select>
          </Field>
          <Field label="Cook Name"><Input value={cookName} onChange={(e) => setCookName(e.target.value)} /></Field>
          <Field label="Cooking Expense (Rs.)"><Input type="number" min="0" step="any" value={cookingExpense} onChange={(e) => setCookingExpense(e.target.value)} /></Field>
          <div className="flex items-end">
            <Button onClick={calculate} disabled={calculating || !recipeId || !(Number(servings) > 0)} className="w-full">
              <Calculator size={16} /> {calculating ? "Calculating…" : "Calculate"}
            </Button>
          </div>
        </div>
      </Card>

      {doneMsg && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-5 py-4 text-sm font-semibold flex items-center gap-2">
          <ChefHat size={18} /> {doneMsg}
        </div>
      )}

      {calc && (
        <Card>
          <CardHeader
            title={`Ingredients for ${num(calc.servings, 0)} servings`}
            subtitle={`Estimated cost ${money(calc.estimated_cost)} · ${money(calc.cost_per_person)} per person`}
            action={
              <div className="flex gap-2">
                {!calc.all_available && <Badge color="orange">Some items short</Badge>}
                <Badge color="green">{money(calc.estimated_cost)}</Badge>
              </div>
            }
          />
          <Table head={["Item", "Required", "Available", "Unit Cost", "Cost", "Status"]}>
            {calc.ingredients.map((i) => (
              <tr key={i.item_id} className={i.enough ? "" : "bg-red-50/50"}>
                <td className="px-4 py-3">
                  <div className="font-medium">{i.name}</div>
                  {i.name_ur && <div className="text-xs text-emerald-900/40">{i.name_ur}</div>}
                </td>
                <td className="px-4 py-3 font-semibold">{num(i.required)} {i.unit_code ?? ""}</td>
                <td className="px-4 py-3">{num(i.available)} {i.unit_code ?? ""}</td>
                <td className="px-4 py-3">{money(i.unit_cost)}</td>
                <td className="px-4 py-3 font-semibold">{money(i.cost)}</td>
                <td className="px-4 py-3">
                  {i.enough ? <Badge color="green">OK</Badge> : <Badge color="red">Short {num(i.short_by)}</Badge>}
                </td>
              </tr>
            ))}
          </Table>
          <div className="px-5 py-4 flex justify-end">
            <Button onClick={issue} disabled={issuing} className="px-6">
              <ChefHat size={18} /> {issuing ? "Issuing…" : "Confirm & Issue Stock"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
