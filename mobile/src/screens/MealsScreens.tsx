import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import { all, get } from '../db';
import * as db from '../db';
import { listItems, listWarehouses, defaultWarehouseId, recipeWithItems } from '../catalog';
import { api, getAuthToken } from '../api';
import { colors, money, num, qty as fmtQty, fmtDate, today, todayLabel } from '../theme';
import { Screen, Card, Row, Muted, Title, SectionTitle, ListRow, Empty, Loading, Badge, Picker, Field, Btn, ErrorBox, Chip } from '../components';
import { enqueue, useSync } from '../sync';
import { useAuth } from '../auth';

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'tea', 'snack', 'event'];

// ================= Top-level meals screen with 4 tabs =================
export default function MealsScreen() {
  const [tab, setTab] = useState<'planner' | 'recipes' | 'prepare' | 'history'>('planner');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Title>Meals</Title>
        <View style={s.tabs}>
          {([['planner', 'Planner'], ['recipes', 'Recipes'], ['prepare', 'Prepare'], ['history', 'History']] as const).map(([k, l]) => (
            <TouchableOpacity key={k} style={[s.tab, tab === k && s.tabOn]} onPress={() => setTab(k)}>
              <Text style={[s.tabText, tab === k && { color: '#fff' }]}>{l}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'planner' && <PlannerTab />}
        {tab === 'recipes' && <RecipesTab goPrepare={(id: string) => { setTab('prepare'); }} />}
        {tab === 'prepare' && <PrepareTab />}
        {tab === 'history' && <HistoryTab />}
      </View>
    </View>
  );
}

// ================= Planner =================
function PlannerTab() {
  const nav = useNavigation<any>();
  const [showForm, setShowForm] = useState(false);
  const [recipeId, setRecipeId] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const [date, setDate] = useState(today());
  const [mealType, setMealType] = useState('lunch');
  const [servings, setServings] = useState('');
  const [err, setErr] = useState('');

  const plans = useQuery<any[]>(() =>
    all(`select mp.*, r.name as recipe_name, r.name_ur as recipe_name_ur
         from meal_plans mp left join recipes r on r.id=mp.recipe_id
         where mp.meal_date >= date('now','-7 days') order by mp.meal_date, mp.meal_type limit 300`), []);
  const recipes = useQuery<any[]>(() => all(`select * from recipes where is_active=1 order by name`), []);

  const save = async () => {
    if (!recipeId && !customName.trim()) { setErr('Choose a recipe or enter a meal name'); return; }
    const id = randomUUID();
    const payload = {
      id, recipe_id: recipeId ?? undefined, custom_name: customName.trim() || undefined,
      meal_date: date, meal_type: mealType, planned_servings: num(servings) || undefined,
    };
    await db.localMealPlanCreate(payload);
    await enqueue('meal_plan.create', payload);
    setShowForm(false); setErr(''); setCustomName(''); setRecipeId(null);
  };

  const byDate = new Map<string, any[]>();
  for (const p of plans.data ?? []) {
    const arr = byDate.get(p.meal_date) ?? [];
    arr.push(p); byDate.set(p.meal_date, arr);
  }

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Btn small label="+ Plan a Meal" icon="add" onPress={() => setShowForm(!showForm)} />
      </View>
      {showForm && (
        <Card>
          <ErrorBox text={err} />
          <Picker label="Recipe" value={recipeId}
            options={(recipes.data ?? []).map((r: any) => ({ id: r.id, label: r.name }))}
            onSelect={id => setRecipeId(id)} placeholder="Choose recipe (or leave for custom)" />
          <Field label="Or custom meal name" value={customName} onChange={setCustomName} placeholder="e.g. Vegetable Biryani" />
          <Field label="Date (YYYY-MM-DD)" value={date} onChange={setDate} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
            {MEAL_TYPES.map(t => <Chip key={t} label={t[0].toUpperCase() + t.slice(1)} active={mealType === t} onPress={() => setMealType(t)} />)}
          </View>
          <Field label="Expected servings" value={servings} onChange={setServings} keyboard="numeric" placeholder="e.g. 50" />
          <Btn label="Save Plan" icon="checkmark" onPress={save} />
        </Card>
      )}
      {plans.loading ? <Loading /> : [...byDate.entries()].map(([d, ps]) => (
        <View key={d}>
          <SectionTitle>{d === today() ? `Today — ${todayLabel()}` : fmtDate(d)}</SectionTitle>
          {ps.map(p => (
            <Card key={p.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: colors.text }}>
                    {(p.meal_type ?? '').toUpperCase()} — {p.recipe_name ?? p.custom_name ?? 'Meal'}
                  </Text>
                  <Muted>{p.planned_servings ? `${p.planned_servings} servings` : 'servings TBD'}</Muted>
                </View>
                <Badge text={p.status?.toUpperCase() ?? 'PLANNED'}
                  color={p.status === 'completed' ? '#fff' : p.status === 'preparing' ? colors.orange : colors.primaryDark}
                  bg={p.status === 'completed' ? colors.primary : p.status === 'preparing' ? colors.orangeBg : colors.primaryLight} />
              </Row>
            </Card>
          ))}
        </View>
      ))}
      {!plans.loading && !(plans.data ?? []).length && <Empty text="No meal plans — tap '+ Plan a Meal'" />}
    </Screen>
  );
}

// ================= Recipes =================
function RecipesTab({ goPrepare }: { goPrepare: (id: string) => void }) {
  const nav = useNavigation<any>();
  const [showForm, setShowForm] = useState(false);
  const recipes = useQuery<any[]>(async () => {
    const rs = await all<any>(`select * from recipes where is_active=1 order by name`);
    const ings = await all<any>(`select * from recipe_ingredients`);
    const its = await all<any>(`select id, name, unit_id from items`);
    const units = await all<any>(`select id, code from units`);
    return rs.map(r => ({
      ...r,
      ingredients: ings.filter(i => i.recipe_id === r.id).map(i => {
        const it = its.find(x => x.id === i.item_id);
        const un = units.find(u => u.id === it?.unit_id);
        return { ...i, item_name: it?.name, unit_code: un?.code };
      }),
    }));
  }, []);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Btn small label="+ New Recipe" icon="add" onPress={() => nav.navigate('RecipeEditor')} />
      </View>
      {(recipes.data ?? []).map(r => (
        <Card key={r.id}>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{r.name}</Text>
              <Muted>{r.meal_type ?? 'custom'} · serves {fmtQty(r.base_servings)} · {r.ingredients.length} ingredients</Muted>
            </View>
            <TouchableOpacity onPress={() => nav.navigate('RecipeEditor', { id: r.id })} style={{ padding: 6 }}>
              <Ionicons name="create-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
          </Row>
          <Muted style={{ marginTop: 6 }}>
            {r.ingredients.slice(0, 4).map((i: any) => `${i.item_name} ${fmtQty(i.qty)}${i.unit_code ? ' ' + i.unit_code : ''}`).join(' · ')}
            {r.ingredients.length > 4 ? ' …' : ''}
          </Muted>
          <View style={{ flexDirection: 'row', marginTop: 10 }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Btn small outline label="Cook This" icon="flame-outline" color={colors.orange}
                onPress={() => nav.navigate('PrepareMeal', { recipeId: r.id })} />
            </View>
          </View>
        </Card>
      ))}
      {!recipes.loading && !(recipes.data ?? []).length && <Empty text="No recipes yet" />}
    </Screen>
  );
}

// ================= Prepare tab (entry point to the cook flow) =================
function PrepareTab() {
  const nav = useNavigation<any>();
  const recipes = useQuery<any[]>(() => all(`select * from recipes where is_active=1 order by name`), []);
  const plans = useQuery<any[]>(() =>
    all(`select mp.*, r.name as recipe_name from meal_plans mp left join recipes r on r.id=mp.recipe_id
         where mp.meal_date >= date('now','-1 day') and mp.status != 'completed'
         order by mp.meal_date limit 50`), []);
  return (
    <Screen>
      <SectionTitle>Cook from a plan</SectionTitle>
      <Card>
        {(plans.data ?? []).map(p => (
          <Row key={p.id} style={{ justifyContent: 'space-between', paddingVertical: 7 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text }}>{p.recipe_name ?? p.custom_name ?? 'Meal'}</Text>
              <Muted>{fmtDate(p.meal_date)} · {p.meal_type} · {p.planned_servings ?? '—'} servings</Muted>
            </View>
            {p.recipe_id && (
              <Btn small label="Cook" icon="flame" color={colors.orange}
                onPress={() => nav.navigate('PrepareMeal', { recipeId: p.recipe_id, planId: p.id })} />
            )}
          </Row>
        ))}
        {!(plans.data ?? []).length && <Muted>No pending meal plans</Muted>}
      </Card>
      <SectionTitle>Or pick any recipe</SectionTitle>
      <Card>
        {(recipes.data ?? []).map(r => (
          <ListRow key={r.id} icon="restaurant-outline" iconColor={colors.orange}
            title={r.name}
            sub={`${r.meal_type ?? 'custom'} · serves ${fmtQty(r.base_servings)}`}
            right={<Ionicons name="chevron-forward" size={18} color={colors.muted} />}
            onPress={() => nav.navigate('PrepareMeal', { recipeId: r.id })} />
        ))}
        {!(recipes.data ?? []).length && <Empty text="No recipes — create one in the Recipes tab" />}
      </Card>
    </Screen>
  );
}

// ================= Recipe editor =================
interface IngLine { key: string; item_id: string | null; qty: string }
export function RecipeEditorScreen({ route }: any) {
  const nav = useNavigation<any>();
  const editId = route?.params?.id as string | undefined;
  const [name, setName] = useState('');
  const [nameUr, setNameUr] = useState('');
  const [mealType, setMealType] = useState('lunch');
  const [baseServings, setBaseServings] = useState('1');
  const [ings, setIngs] = useState<IngLine[]>([{ key: '1', item_id: null, qty: '' }]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const items = useQuery<any[]>(() => listItems(), []);
  const existing = useQuery<any>(async () => editId ? recipeWithItems(editId) : null, [editId]);

  React.useEffect(() => {
    if (existing.data && !name) {
      setName(existing.data.name ?? '');
      setNameUr(existing.data.name_ur ?? '');
      setMealType(existing.data.meal_type ?? 'lunch');
      setBaseServings(String(existing.data.base_servings ?? 1));
      if (existing.data.ingredients?.length) {
        setIngs(existing.data.ingredients.map((i: any, idx: number) => ({
          key: String(idx), item_id: i.item_id, qty: String(i.qty),
        })));
      }
    }
  }, [existing.data]);

  const setIng = (key: string, patch: Partial<IngLine>) =>
    setIngs(ls => ls.map(l => l.key === key ? { ...l, ...patch } : l));

  const save = async () => {
    if (!name.trim()) { setErr('Recipe name is required'); return; }
    const valid = ings.filter(i => i.item_id && num(i.qty) > 0);
    if (!valid.length) { setErr('Add at least one ingredient'); return; }
    setBusy(true); setErr('');
    try {
      const id = editId ?? randomUUID();
      const payload = {
        id, name: name.trim(), name_ur: nameUr.trim() || undefined,
        meal_type: mealType, base_servings: num(baseServings) || 1,
        ingredients: valid.map(i => ({ item_id: i.item_id, qty: num(i.qty) })),
      };
      if (editId) {
        await db.localRecipeUpdate(payload);
        await enqueue('recipe.update', payload);
      } else {
        await db.localRecipeCreate(payload);
        await enqueue('recipe.create', payload);
      }
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>{editId ? 'Edit Recipe' : 'New Recipe'}</Title>
      <Card>
        <ErrorBox text={err} />
        <Field label="Recipe name *" value={name} onChange={setName} placeholder="e.g. Chicken Biryani" />
        <Field label="Name in Urdu (optional)" value={nameUr} onChange={setNameUr} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
          {MEAL_TYPES.map(t => <Chip key={t} label={t[0].toUpperCase() + t.slice(1)} active={mealType === t} onPress={() => setMealType(t)} />)}
        </View>
        <Field label="Base servings (this recipe makes)" value={baseServings} onChange={setBaseServings} keyboard="decimal-pad" />
      </Card>
      <SectionTitle>Ingredients</SectionTitle>
      <Card>
        {ings.map((l, idx) => {
          const it = (items.data ?? []).find(i => i.id === l.item_id);
          return (
            <View key={l.key} style={{ marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Picker value={l.item_id} placeholder="Choose ingredient…"
                    options={(items.data ?? []).map(i => ({ id: i.id, label: i.name, sub: i.unit_code ?? '' }))}
                    onSelect={id => setIng(l.key, { item_id: id })} />
                </View>
                {ings.length > 1 && (
                  <TouchableOpacity onPress={() => setIngs(ls => ls.filter(x => x.key !== l.key))} style={{ marginLeft: 6 }}>
                    <Ionicons name="trash-outline" size={20} color={colors.red} />
                  </TouchableOpacity>
                )}
              </View>
              <Field label={`Quantity ${it?.unit_code ? `(${it.unit_code})` : ''}`} value={l.qty}
                onChange={v => setIng(l.key, { qty: v })} keyboard="decimal-pad" placeholder="0" />
            </View>
          );
        })}
        <Btn small outline label="+ Add ingredient" icon="add" color={colors.primary}
          onPress={() => setIngs(ls => [...ls, { key: String(Date.now()), item_id: null, qty: '' }])} />
      </Card>
      <Btn label={busy ? 'Saving…' : 'Save Recipe'} icon="checkmark" onPress={save} disabled={busy} />
    </Screen>
  );
}

// ================= Prepare meal =================
interface CalcLine {
  item_id: string; name: string; unit_code?: string; required: number;
  available: number; unit_cost: number; cost: number; enough: boolean; short_by: number;
}

export function PrepareMealScreen({ route }: any) {
  const nav = useNavigation<any>();
  const presetRecipe = route?.params?.recipeId as string | undefined;
  const presetPlan = route?.params?.planId as string | undefined;
  const [recipeId, setRecipeId] = useState<string | null>(presetRecipe ?? null);
  const [servings, setServings] = useState('');
  const [warehouseId, setWarehouseId] = useState<string | null>(null);
  const [mealName, setMealName] = useState('');
  const [mealType, setMealType] = useState('lunch');
  const [cookName, setCookName] = useState('');
  const [cookingExpense, setCookingExpense] = useState('');
  const [calc, setCalc] = useState<any>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const recipes = useQuery<any[]>(() => all(`select * from recipes where is_active=1 order by name`), []);
  const whs = useQuery<any[]>(() => listWarehouses(), []);
  React.useEffect(() => { if (!warehouseId) defaultWarehouseId().then(id => id && setWarehouseId(id)); }, []);
  React.useEffect(() => {
    if (presetRecipe && recipes.data) {
      const r = recipes.data.find(x => x.id === presetRecipe);
      if (r && !mealName) { setMealName(r.name); setMealType(r.meal_type ?? 'lunch'); }
    }
  }, [recipes.data, presetRecipe]);

  const doCalc = async () => {
    setErr('');
    if (!recipeId) { setErr('Choose a recipe'); return; }
    if (num(servings) <= 0) { setErr('Enter number of servings'); return; }
    if (!warehouseId) { setErr('Choose warehouse'); return; }
    setBusy(true);
    try {
      if (getAuthToken()) {
        try {
          const res = await api.post('/meals/calculate', {
            recipe_id: recipeId, servings: num(servings), warehouse_id: warehouseId,
          });
          setCalc(res);
          setBusy(false);
          return;
        } catch { /* fall through to local calc */ }
      }
      // local recipe math
      const recipe = await recipeWithItems(recipeId);
      if (!recipe) { setErr('Recipe not found'); setBusy(false); return; }
      const scale = num(servings) / num(recipe.base_servings || 1);
      const lines: CalcLine[] = [];
      let totalCost = 0;
      let allOk = true;
      for (const ing of recipe.ingredients ?? []) {
        const required = Math.round(num(ing.qty) * scale * 10000) / 10000;
        const bal = await get<any>(
          `select qty, avg_cost from stock_balances where item_id=? and warehouse_id=?`,
          [ing.item_id, warehouseId]);
        const available = num(bal?.qty);
        const unitCost = num(bal?.avg_cost);
        const cost = Math.round(required * unitCost * 100) / 100;
        totalCost += cost;
        const enough = available + 1e-9 >= required;
        if (!enough) allOk = false;
        lines.push({
          item_id: ing.item_id, name: ing.item_name ?? ing.item_id,
          unit_code: ing.unit_code, required, available, unit_cost: unitCost,
          cost, enough, short_by: enough ? 0 : Math.round((required - available) * 10000) / 10000,
        });
      }
      setCalc({
        recipe: { id: recipe.id, name: recipe.name },
        servings: num(servings),
        ingredients: lines,
        estimated_cost: Math.round(totalCost * 100) / 100,
        cost_per_person: Math.round((totalCost / num(servings)) * 100) / 100,
        all_available: allOk,
      });
    } catch (e: any) { setErr(e?.message ?? 'Calculation failed'); }
    finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!calc) return;
    setBusy(true); setErr('');
    try {
      const id = randomUUID();
      const payload = {
        id, name: mealName.trim() || calc.recipe?.name || 'Meal',
        meal_date: today(), meal_type: mealType,
        planned_servings: num(servings), recipe_id: recipeId ?? undefined,
        meal_plan_id: presetPlan ?? undefined,
        warehouse_id: warehouseId, cook_name: cookName.trim() || undefined,
        cooking_expense: num(cookingExpense) || 0,
        ingredients: calc.ingredients.map((i: CalcLine) => ({ item_id: i.item_id, qty: i.required })),
      };
      await db.localMealIssue({ ...payload, created_at: new Date().toISOString() });
      await enqueue('meal.issue', payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <Title>Prepare Meal</Title>
      <Muted>Calculate ingredients needed, then issue stock</Muted>
      <Card>
        <ErrorBox text={err} />
        <Picker label="Recipe *" value={recipeId}
          options={(recipes.data ?? []).map((r: any) => ({ id: r.id, label: r.name }))}
          onSelect={id => { setRecipeId(id); setCalc(null); }} placeholder="Choose recipe" />
        <Field label="Meal name" value={mealName} onChange={setMealName} placeholder="defaults to recipe name" />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
          {MEAL_TYPES.map(t => <Chip key={t} label={t[0].toUpperCase() + t.slice(1)} active={mealType === t} onPress={() => setMealType(t)} />)}
        </View>
        <Field label="Servings *" value={servings} onChange={v => { setServings(v); setCalc(null); }} keyboard="numeric" placeholder="e.g. 50" />
        <Picker label="Warehouse *" value={warehouseId}
          options={(whs.data ?? []).map((w: any) => ({ id: w.id, label: w.name }))}
          onSelect={id => { setWarehouseId(id); setCalc(null); }} placeholder="Choose warehouse" />
        <Field label="Cook name (optional)" value={cookName} onChange={setCookName} />
        <Field label="Cooking expense Rs. (gas etc.)" value={cookingExpense} onChange={setCookingExpense} keyboard="decimal-pad" />
        <Btn label={busy && !calc ? 'Calculating…' : 'Calculate Ingredients'} icon="calculator-outline"
          color={colors.blue} onPress={doCalc} disabled={busy && !calc} />
      </Card>

      {calc && (
        <Card>
          <SectionTitle>Ingredients needed — {calc.servings} servings</SectionTitle>
          {(calc.ingredients as CalcLine[]).map(l => (
            <Row key={l.item_id} style={{ justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '700', color: l.enough ? colors.text : colors.red }}>{l.name}</Text>
                <Muted>
                  need {fmtQty(l.required)} {l.unit_code ?? ''} · have {fmtQty(l.available)}
                  {!l.enough ? ` (short ${fmtQty(l.short_by)})` : ''}
                </Muted>
              </View>
              <Text style={{ fontWeight: '700', color: colors.text }}>{money(l.cost)}</Text>
            </Row>
          ))}
          <Row style={{ justifyContent: 'space-between', marginTop: 10 }}>
            <Muted>Estimated ingredient cost</Muted>
            <Text style={{ fontWeight: '800', fontSize: 16, color: colors.primaryDark }}>{money(calc.estimated_cost)}</Text>
          </Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <Muted>Cost per person</Muted>
            <Text style={{ fontWeight: '800', color: colors.blue }}>{money(calc.cost_per_person)}</Text>
          </Row>
          {calc.all_available === false && (
            <View style={{ backgroundColor: colors.orangeBg, borderRadius: 8, padding: 8, marginTop: 8 }}>
              <Muted style={{ color: colors.orange }}>Some ingredients are short — you can still cook, stock will go negative-warning.</Muted>
            </View>
          )}
          <Btn label={busy ? 'Issuing…' : 'Confirm & Issue Stock'} icon="checkmark-circle"
            color={colors.primary} onPress={confirm} disabled={busy} />
        </Card>
      )}
    </Screen>
  );
}

// ================= History =================
function HistoryTab() {
  const nav = useNavigation<any>();
  const meals = useQuery<any[]>(() =>
    all(`select m.*, r.name as recipe_name from meals m left join recipes r on r.id=m.recipe_id
         order by m.meal_date desc, m.created_at desc limit 200`), []);
  const [completeFor, setCompleteFor] = useState<any | null>(null);

  return (
    <Screen>
      {(meals.data ?? []).map(m => {
        const cpp = m.actual_servings ? num(m.total_cost) / num(m.actual_servings) : null;
        return (
          <Card key={m.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', fontSize: 16, color: colors.text }}>{m.name}</Text>
                <Muted>{fmtDate(m.meal_date)} · {m.meal_type} · {m.planned_servings ?? '—'} planned{m.actual_servings ? ` / ${m.actual_servings} served` : ''}</Muted>
              </View>
              <Badge text={m.status?.toUpperCase() ?? 'PLANNED'}
                color={m.status === 'completed' ? '#fff' : colors.orange}
                bg={m.status === 'completed' ? colors.primary : colors.orangeBg} />
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
              <Muted>Total cost {money(m.total_cost)}{cpp != null ? ` · ${money(cpp)}/person` : ''}</Muted>
              {m.status !== 'completed' ? (
                <Btn small label="Complete" icon="checkmark-done" color={colors.primary}
                  onPress={() => setCompleteFor(m)} />
              ) : (
                <Btn small outline label="Cook Again" icon="repeat" color={colors.blue}
                  onPress={() => nav.navigate('PrepareMeal', { recipeId: m.recipe_id })} />
              )}
            </Row>
          </Card>
        );
      })}
      {!meals.loading && !(meals.data ?? []).length && <Empty text="No meals cooked yet" />}
      {completeFor && <CompleteMealModal meal={completeFor} onClose={() => setCompleteFor(null)} />}
    </Screen>
  );
}

// ================= Complete meal modal =================
function CompleteMealModal({ meal, onClose }: { meal: any; onClose: () => void }) {
  const [actual, setActual] = useState(String(meal.planned_servings ?? ''));
  const [returns, setReturns] = useState<Record<string, string>>({});
  const [wasteQty, setWasteQty] = useState('');
  const [wasteCost, setWasteCost] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const consumptions = useQuery<any[]>(() =>
    all(`select mc.*, i.name as item_name, u.code as unit_code
         from meal_consumptions mc
         left join items i on i.id=mc.item_id
         left join units u on u.id=i.unit_id
         where mc.meal_id=?`, [meal.id]), [meal.id]);

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const retList = Object.entries(returns)
        .filter(([, v]) => num(v) > 0)
        .map(([item_id, v]) => ({ item_id, qty: num(v) }));
      const payload = {
        id: meal.id,
        actual_servings: num(actual) || null,
        returns: retList,
        waste_qty: num(wasteQty) || null,
        waste_cost: num(wasteCost) || null,
      };
      await db.localMealComplete(meal.id, payload);
      await enqueue('meal.complete', { id: meal.id, payload });
      onClose();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: colors.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: '85%', padding: 18, paddingBottom: 34 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Title size={18}>Complete: {meal.name}</Title>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={26} color={colors.text} /></TouchableOpacity>
          </View>
          <Muted>Enter actual servings and any food returned to store</Muted>
          <Card>
            <ErrorBox text={err} />
            <Field label="Actual servings" value={actual} onChange={setActual} keyboard="numeric" />
            <Field label="Waste quantity (optional)" value={wasteQty} onChange={setWasteQty} keyboard="decimal-pad" />
            <Field label="Waste cost Rs. (optional)" value={wasteCost} onChange={setWasteCost} keyboard="decimal-pad" />
          </Card>
          <SectionTitle>Returned to store (unused qty)</SectionTitle>
          <Card>
            {(consumptions.data ?? []).map(c => (
              <View key={c.item_id} style={{ marginBottom: 8 }}>
                <Muted>{c.item_name} — used {fmtQty(c.qty)} {c.unit_code ?? ''}</Muted>
                <Field label={`Return qty ${c.unit_code ? `(${c.unit_code})` : ''}`}
                  value={returns[c.item_id] ?? ''}
                  onChange={v => setReturns(r => ({ ...r, [c.item_id]: v }))}
                  keyboard="decimal-pad" placeholder="0" />
              </View>
            ))}
            {consumptions.loading && <Loading />}
          </Card>
          <Btn label={busy ? 'Saving…' : 'Mark Meal Complete'} icon="checkmark-circle" onPress={save} disabled={busy} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 12, padding: 4, marginTop: 10, marginBottom: 12 },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tabOn: { backgroundColor: colors.primary },
  tabText: { fontWeight: '700', fontSize: 13, color: colors.muted },
});
