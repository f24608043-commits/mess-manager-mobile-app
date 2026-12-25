import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, FlatList, TextInput, ScrollView, Alert, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { randomUUID } from 'expo-crypto';
import { useQuery } from '../hooks';
import {
  all, get, exec, listItems, listRecipes, recipeIngredients,
  planCreate, planUpdate, planDelete, planDishes, recipeCreate, recipeUpdate,
  recipeDelete, mealRequirements, mealIssue, mealComplete, mealDelete,
  defaultWarehouseId, notifyDbChange,
  listWeeklyTemplates, createWeeklyTemplate, updateWeeklyTemplate, deleteWeeklyTemplate,
  getWeeklyTemplateMeals, saveWeeklyTemplateMeal, getWeeklyTemplateDishes, saveWeeklyTemplateDishes,
  applyWeeklyTemplateToDate,
} from '../db';
import { useLang } from '../i18n';
import { colors, num, qty as fmtQty, fmtDate, today, addDays } from '../theme';
import {
  Screen, Card, Row, Muted, Title, SectionTitle, Chip, ListRow, Empty, Loading,
  Badge, Picker, Field, Btn, ErrorBox, Confirm, AppHeader,
} from '../components';
import * as db from '../db';
import DateTimePicker from '@react-native-community/datetimepicker';

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'tea', 'snacks', 'event'];

// ======================================================================
// Top-level: 5 internal sections
// ======================================================================
export default function MealsScreen() {
  const [tab, setTab] = useState<'planner' | 'menu' | 'prepare' | 'history' | 'templates'>('planner');
  const { t } = useLang();
  const labels: Record<string, string> = {
    planner: t('mealPlanner'), menu: t('menuBuilder'),
    prepare: t('prepareMeal'), history: t('mealHistory'),
    templates: 'Weekly Menu',
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
        <AppHeader title={t('meals')} />
        <View style={s.tabs}>
          {(['planner', 'menu', 'prepare', 'history', 'templates'] as const).map(k => (
            <TouchableOpacity key={k} style={[s.tab, tab === k && s.tabOn]} onPress={() => setTab(k)}>
              <Text style={[s.tabText, tab === k && { color: '#fff' }]} numberOfLines={1}>{labels[k]}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <View style={{ flex: 1 }}>
        {tab === 'planner' && <PlannerTab goPrepare={() => setTab('prepare')} />}
        {tab === 'menu' && <MenuBuilderTab />}
        {tab === 'prepare' && <PrepareTab />}
        {tab === 'history' && <HistoryTab />}
        {tab === 'templates' && <WeeklyTemplatesTab />}
      </View>
    </View>
  );
}

// ======================================================================
// Meal Planner — schedule meals per date, multiple dishes per meal
// ======================================================================
function PlannerTab({ goPrepare }: { goPrepare: () => void }) {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const [date, setDate] = useState(today());
  const [showForm, setShowForm] = useState(false);
  const [editPlan, setEditPlan] = useState<any | null>(null);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);

  const plans = useQuery<any[]>(() =>
    all(`select * from meal_plans where meal_date=? order by meal_type`, [date]), [date]);
  const weekPlans = useQuery<any[]>(() => {
    const start = addDays(date, -((new Date(date + 'T00:00:00').getDay() + 6) % 7)); // Monday
    return all(`select * from meal_plans where meal_date>=? and meal_date<=?
                order by meal_date, meal_type`, [start, addDays(start, 6)]);
  }, [date]);
  const templates = useQuery<any[]>(() => listWeeklyTemplates(), []);

  const applyTemplate = async (templateId: string) => {
    Alert.alert('Apply Weekly Template', 'This will create meal plans for the week starting from the selected date. Existing plans for those dates will be replaced.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Apply', style: 'destructive', onPress: async () => {
        await applyWeeklyTemplateToDate(templateId, date);
        setShowTemplatePicker(false);
      }},
    ]);
  };

  const copyDay = async (fromDate: string, toDate: string) => {
    const src = await all<any>(`select * from meal_plans where meal_date=?`, [fromDate]);
    for (const p of src) {
      const dishes = await planDishes(p.id);
      await planCreate({
        meal_date: toDate, meal_type: p.meal_type,
        expected_people: p.expected_people, notes: p.notes,
        dishes: dishes.map((d: any) => ({ recipe_id: d.recipe_id, custom_name: d.custom_name })),
      });
    }
  };

  const del = (p: any) => {
    Alert.alert('Delete plan?', 'This removes the planned meal (no stock affected).', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => planDelete(p.id) },
    ]);
  };

  return (
    <Screen>
      {/* date navigation */}
      <View style={s.dateNav}>
        <TouchableOpacity onPress={() => setDate(addDays(date, -1))} style={s.dateBtn}>
          <Ionicons name="chevron-back" size={20} color={colors.primary} />
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setShowDatePicker(true)}>
          <Text style={s.dateText}>{fmtDate(date)}{date === today() ? ` · ${t('today')}` : ''}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setDate(addDays(date, 1))} style={s.dateBtn}>
          <Ionicons name="chevron-forward" size={20} color={colors.primary} />
        </TouchableOpacity>
        <View style={{ flex: 1 }} />
        <Chip label={view === 'day' ? 'Week' : 'Day'} active={false}
          onPress={() => setView(view === 'day' ? 'week' : 'day')} />
      </View>

      {showDatePicker && (
        <DateTimePicker
          value={new Date(date + 'T00:00:00')}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(event, selectedDate) => {
            if (selectedDate) {
              setDate(selectedDate.toISOString().slice(0, 10));
            }
            setShowDatePicker(false);
          }}
        />
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn small outline label="⧉ Yesterday" icon="copy-outline" color={colors.primaryDark}
            onPress={() => copyDay(addDays(date, -1), date)} />
          <Btn small outline label="⧉ Last week" icon="copy-outline" color={colors.primaryDark}
            onPress={() => copyDay(addDays(date, -7), date)} />
          <Btn small outline label="📅 Apply Template" icon="calendar-outline" color={colors.primary}
            onPress={() => setShowTemplatePicker(true)} />
        </View>
        <Btn small label={`+ ${t('planMeal')}`} icon="add" onPress={() => { setEditPlan(null); setShowForm(true); }} />
      </View>

      {showForm && (
        <PlanForm
          date={date} plan={editPlan}
          onClose={() => { setShowForm(false); setEditPlan(null); }} />
      )}

      {view === 'day' ? (
        <>
          {MEAL_TYPES.map(mt => {
            const ps = (plans.data ?? []).filter(p => p.meal_type === mt);
            if (!ps.length && mt !== 'lunch') return null;
            return (
              <View key={mt}>
                <SectionTitle>{t(mt as any) ?? mt}</SectionTitle>
                {ps.map(p => <PlanCard key={p.id} plan={p} onEdit={() => { setEditPlan(p); setShowForm(true); }} onDelete={() => del(p)} onCook={goPrepare} />)}
                {!ps.length && <Card><Muted>No {mt} planned</Muted></Card>}
              </View>
            );
          })}
          {!(plans.data ?? []).length && !plans.loading && (
            <Empty text="No meals planned — tap '+ Plan Meal'" />
          )}
        </>
      ) : (
        <WeekView start={addDays(date, -((new Date(date + 'T00:00:00').getDay() + 6) % 7))} plans={weekPlans.data ?? []} />
      )}

      {showTemplatePicker && (
        <Modal visible transparent animationType="slide">
          <View style={s.modalBg}>
            <View style={s.sheet}>
              <Title size={17}>Apply Weekly Menu Template</Title>
              <Muted>Starting from: {fmtDate(date)}</Muted>
              {(templates.data ?? []).length === 0 ? (
                <Card>
                  <Muted>No templates found. Create one in the Weekly Menu tab first.</Muted>
                </Card>
              ) : (
                (templates.data ?? []).map(t => (
                  <Card key={t.id} style={{ marginBottom: 8 }}>
                    <TouchableOpacity onPress={() => applyTemplate(t.id)}>
                      <Text style={{ fontWeight: '700', color: colors.text }}>{t.name}</Text>
                      <Muted>Tap to apply from {fmtDate(date)}</Muted>
                    </TouchableOpacity>
                  </Card>
                ))
              )}
              <Btn outline label="Cancel" onPress={() => setShowTemplatePicker(false)} />
            </View>
          </View>
        </Modal>
      )}
    </Screen>
  );
}

function PlanCard({ plan, onEdit, onDelete, onCook }: {
  plan: any; onEdit: () => void; onDelete: () => void; onCook: () => void;
}) {
  const dishes = useQuery<any[]>(() => planDishes(plan.id), [plan.id]);
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: '800', color: colors.text, textTransform: 'capitalize' }}>
            {plan.meal_type}
            {plan.expected_people ? ` · ${plan.expected_people} servings` : ''}
          </Text>
          {(dishes.data ?? []).map((d: any) => (
            <Text key={d.id} style={{ color: colors.text, fontSize: 14, marginTop: 2 }}>
              • {d.recipe_name ?? d.custom_name}
            </Text>
          ))}
          {plan.notes ? <Muted>{plan.notes}</Muted> : null}
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Badge text={(plan.status ?? 'planned').toUpperCase()}
            color={plan.status === 'completed' ? '#fff' : plan.status === 'cooking' ? '#fff' : colors.primaryDark}
            bg={plan.status === 'completed' ? colors.primary : plan.status === 'cooking' ? colors.orange : colors.primaryLight} />
          <View style={{ flexDirection: 'row', marginTop: 8 }}>
            {plan.status !== 'completed' && (
              <TouchableOpacity onPress={onCook} style={s.miniBtn}>
                <Ionicons name="flame-outline" size={15} color="#fff" />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={onEdit} style={[s.miniBtn, { backgroundColor: colors.blue, marginLeft: 6 }]}>
              <Ionicons name="create-outline" size={15} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity onPress={onDelete} style={[s.miniBtn, { backgroundColor: colors.red, marginLeft: 6 }]}>
              <Ionicons name="trash-outline" size={15} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>
      </Row>
    </Card>
  );
}

function WeekView({ start, plans }: { start: string; plans: any[] }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <Card>
      {days.map(d => {
        const ps = plans.filter(p => p.meal_date === d);
        return (
          <View key={d} style={{ paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Text style={{ fontWeight: '800', color: colors.primaryDark }}>{fmtDate(d)}</Text>
            {ps.length ? ps.map(p => (
              <Muted key={p.id}>{p.meal_type}: {p.expected_people ?? '?'} ppl · {p.status}</Muted>
            )) : <Muted>No meals</Muted>}
          </View>
        );
      })}
    </Card>
  );
}

// ---------- plan form (create / edit) ----------
function PlanForm({ date, plan, onClose }: { date: string; plan: any | null; onClose: () => void }) {
  const { t } = useLang();
  const [mealType, setMealType] = useState(plan?.meal_type ?? 'lunch');
  const [mealDate, setMealDate] = useState(plan?.meal_date ?? date);
  const [people, setPeople] = useState(plan?.expected_people ? String(plan.expected_people) : '');
  const [notes, setNotes] = useState(plan?.notes ?? '');
  const [dishes, setDishes] = useState<{ recipe_id?: string; custom_name?: string }[]>([]);
  const [custom, setCustom] = useState('');
  const [err, setErr] = useState('');

  const recipes = useQuery<any[]>(() => listRecipes(), []);
  const existing = useQuery<any[]>(() => plan ? planDishes(plan.id) : Promise.resolve([]), [plan?.id]);
  // initialize dish selection once the plan's dishes finish loading
  // (adjust-state-during-render pattern — React-sanctioned derived state)
  const [initFor, setInitFor] = useState<string | null>(null);
  if (plan && existing.data && initFor !== plan.id) {
    setInitFor(plan.id);
    setDishes(existing.data.map((d: any) => ({ recipe_id: d.recipe_id, custom_name: d.custom_name })));
  }

  const toggleRecipe = (id: string) =>
    setDishes(ds => ds.some(d => d.recipe_id === id)
      ? ds.filter(d => d.recipe_id !== id)
      : [...ds, { recipe_id: id }]);

  const save = async () => {
    const allDishes = [...dishes, ...(custom.trim() ? [{ custom_name: custom.trim() }] : [])];
    if (!allDishes.length) { setErr('Add at least one dish'); return; }
    const payload = {
      meal_date: mealDate, meal_type: mealType,
      expected_people: Number(people) || undefined, notes: notes || undefined,
      dishes: allDishes,
    };
    if (plan) await planUpdate(plan.id, payload);
    else await planCreate(payload);
    onClose();
  };

  return (
    <Card style={{ borderWidth: 1.5, borderColor: colors.primary }}>
      <ErrorBox text={err} />
      <Field label={t('date')} value={mealDate} onChange={setMealDate} placeholder="YYYY-MM-DD" />
      <View style={{ marginBottom: 12 }}>
        <Text style={components.fieldLabelStyle}>Meal type</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {MEAL_TYPES.map(mt => (
            <Chip key={mt} label={mt[0].toUpperCase() + mt.slice(1)} active={mealType === mt}
              onPress={() => setMealType(mt)} />
          ))}
        </View>
      </View>
      <Field label={t('expectedPeople')} value={people} onChange={setPeople}
        keyboard="numeric" placeholder="e.g. 300" />
      <Text style={components.fieldLabelStyle}>Dishes</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
        {(recipes.data ?? []).map((r: any) => {
          const on = dishes.some(d => d.recipe_id === r.id);
          return (
            <Chip key={r.id} label={r.name} active={on} color={colors.primaryDark}
              onPress={() => toggleRecipe(r.id)} />
          );
        })}
      </View>
      {dishes.map((d, i) => (
        <Row key={i} style={{ justifyContent: 'space-between', paddingVertical: 3 }}>
          <Text style={{ color: colors.text, fontWeight: '600' }}>
            {(recipes.data ?? []).find(r => r.id === d.recipe_id)?.name ?? d.custom_name}
          </Text>
          <TouchableOpacity onPress={() => setDishes(ds => ds.filter((_, j) => j !== i))}>
            <Ionicons name="close-circle" size={18} color={colors.red} />
          </TouchableOpacity>
        </Row>
      ))}
      <Field label="Or custom dish name" value={custom} onChange={setCustom}
        placeholder="e.g. Raita, Salad, Kheer" />
      <Field label={t('notesLbl')} value={notes} onChange={setNotes} multiline
        placeholder="e.g. extra servings for guests" />
      <View style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Btn label={t('save')} icon="checkmark" onPress={save} />
        </View>
        <View style={{ flex: 1 }}>
          <Btn outline label={t('cancel')} onPress={onClose} />
        </View>
      </View>
    </Card>
  );
}

// ======================================================================
// Menu Builder — dishes (recipes) CRUD
// ======================================================================
function MenuBuilderTab() {
  const nav = useNavigation<any>();
  const { t } = useLang();
  const recipes = useQuery<any[]>(() => listRecipes(), []);
  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Btn small label={`+ ${t('newDish')}`} icon="add" onPress={() => nav.navigate('RecipeForm')} />
      </View>
      {(recipes.data ?? []).map(r => (
        <ListRow key={r.id}
          title={r.name}
          sub={`${r.meal_type ?? 'any'} · serves ${fmtQty(r.base_servings)} · ${r.name_ur ?? ''}`}
          icon="restaurant-outline" iconColor={colors.primary}
          onPress={() => nav.navigate('RecipeForm', { id: r.id })} />
      ))}
      {!(recipes.data ?? []).length && !recipes.loading && <Empty text={t('empty')} />}
    </Screen>
  );
}

export function RecipeFormScreen({ route }: any) {
  const nav = useNavigation<any>();
  const editId = route.params?.id as string | undefined;
  const { t } = useLang();
  const [f, setF] = useState({ name: '', name_ur: '', meal_type: 'lunch', base_servings: '100', instructions: '', notes: '' });
  const [ings, setIngs] = useState<{ item_id: string | null; qty: string }[]>([{ item_id: null, qty: '' }]);
  const [err, setErr] = useState('');
  const [loaded, setLoaded] = useState(!editId);

  const items = useQuery<any[]>(() => listItems(), []);
  const itemMap = new Map((items.data ?? []).map(i => [i.id, i]));

  useQuery(async () => {
    if (!editId) return null;
    const r = await get<any>(`select * from recipes where id=?`, [editId]);
    if (r) {
      setF({
        name: r.name ?? '', name_ur: r.name_ur ?? '', meal_type: r.meal_type ?? 'lunch',
        base_servings: String(r.base_servings ?? 100), instructions: r.instructions ?? '', notes: r.notes ?? '',
      });
      const ri = await recipeIngredients(editId);
      setIngs(ri.length ? ri.map((x: any) => ({ item_id: x.item_id, qty: String(x.qty) })) : [{ item_id: null, qty: '' }]);
      setLoaded(true);
    }
    return null;
  }, [editId]);

  const setIng = (idx: number, patch: any) =>
    setIngs(ls => ls.map((l, i) => i === idx ? { ...l, ...patch } : l));

  const save = async () => {
    if (!f.name.trim()) { setErr('Dish name is required'); return; }
    const ingredients = ings.filter(i => i.item_id && Number(i.qty) > 0)
      .map(i => ({ item_id: i.item_id!, qty: Number(i.qty) }));
    if (!ingredients.length) { setErr('Add at least one ingredient'); return; }
    try {
      const payload = {
        name: f.name.trim(), name_ur: f.name_ur || undefined, meal_type: f.meal_type,
        base_servings: Number(f.base_servings) || 1,
        instructions: f.instructions || undefined, notes: f.notes || undefined,
        ingredients,
      };
      if (editId) await recipeUpdate(editId, payload);
      else await recipeCreate(payload);
      nav.goBack();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
  };

  const duplicate = async () => {
    const r = await get<any>(`select * from recipes where id=?`, [editId]);
    if (!r) return;
    const ri = await recipeIngredients(editId!);
    await recipeCreate({
      name: `${r.name} (copy)`, name_ur: r.name_ur, meal_type: r.meal_type,
      base_servings: r.base_servings, instructions: r.instructions, notes: r.notes,
      ingredients: ri.map((x: any) => ({ item_id: x.item_id, qty: x.qty })),
    });
    nav.goBack();
  };

  const del = () => {
    Alert.alert('Delete dish?', 'It will be hidden but meal history is preserved.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await recipeDelete(editId!); nav.goBack(); } },
    ]);
  };

  if (!loaded) return <Screen><Loading /></Screen>;

  return (
    <Screen>
      <AppHeader title={editId ? t('edit') : t('newDish')} onBack />
      <Card>
        <ErrorBox text={err} />
        <Field label={`Dish name *`} value={f.name} onChange={v => setF(p => ({ ...p, name: v }))} placeholder="e.g. Chicken Pulao" />
        <Field label="Urdu name" value={f.name_ur} onChange={v => setF(p => ({ ...p, name_ur: v }))} placeholder="چکن پلاؤ" />
        <View style={{ marginBottom: 12 }}>
          <Text style={components.fieldLabelStyle}>Meal type</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {MEAL_TYPES.map(mt => (
              <Chip key={mt} label={mt[0].toUpperCase() + mt.slice(1)} active={f.meal_type === mt}
                onPress={() => setF(p => ({ ...p, meal_type: mt }))} />
            ))}
          </View>
        </View>
        <Field label="Standard number of people" value={f.base_servings}
          onChange={v => setF(p => ({ ...p, base_servings: v }))} keyboard="numeric" />
      </Card>

      <SectionTitle>{t('ingredients')}</SectionTitle>
      {ings.map((ing, idx) => {
        const it = ing.item_id ? itemMap.get(ing.item_id) : null;
        return (
          <Card key={idx}>
            <Picker label="Ingredient" value={ing.item_id}
              options={(items.data ?? []).map((i: any) => ({
                id: i.id, label: i.name, sub: `${fmtQty(i.total_qty)} ${i.unit_code ?? ''} in stock`,
              }))}
              onSelect={id => setIng(idx, { item_id: id })} placeholder="Choose stock item" />
            {it && <Muted>Unit: {it.unit_code ?? ''} · In stock: {fmtQty(it.total_qty)}</Muted>}
            <Field label={`Quantity for ${fmtQty(Number(f.base_servings) || 1)} people (${it?.unit_code ?? 'unit'})`}
              value={ing.qty} onChange={v => setIng(idx, { qty: v })} keyboard="decimal-pad" />
            <Btn small outline label="Remove" icon="close" color={colors.red}
              onPress={() => setIngs(ls => ls.length > 1 ? ls.filter((_, i) => i !== idx) : ls)} />
          </Card>
        );
      })}
      <Btn outline label={`+ ${t('add')}`} icon="add" color={colors.primary}
        onPress={() => setIngs(ls => [...ls, { item_id: null, qty: '' }])} />

      <Card>
        <Field label="Preparation instructions" value={f.instructions}
          onChange={v => setF(p => ({ ...p, instructions: v }))} multiline />
        <Field label={t('notesLbl')} value={f.notes} onChange={v => setF(p => ({ ...p, notes: v }))} multiline />
      </Card>
      <Btn label={t('save')} icon="checkmark" onPress={save} />
      {editId && (
        <View style={{ flexDirection: 'row', marginTop: 8 }}>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Btn outline label="Duplicate" icon="copy-outline" color={colors.primaryDark} onPress={duplicate} />
          </View>
          <View style={{ flex: 1 }}>
            <Btn outline label={t('delete')} icon="trash-outline" color={colors.red} onPress={del} />
          </View>
        </View>
      )}
    </Screen>
  );
}

// ======================================================================
// Prepare Meal — scale ingredients, check stock, issue
// ======================================================================
function PrepareTab() {
  const { t } = useLang();
  const nav = useNavigation<any>();
  const [planId, setPlanId] = useState<string | null>(null);
  const [recipeIds, setRecipeIds] = useState<string[]>([]);
  const [servings, setServings] = useState('');
  const [cookName, setCookName] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [qtyEdits, setQtyEdits] = useState<Record<string, string>>({});

  const plans = useQuery<any[]>(() =>
    all(`select * from meal_plans where status in ('planned','cooking')
         order by meal_date desc, meal_type limit 50`), []);
  const recipes = useQuery<any[]>(() => listRecipes(), []);

  const plan = planId ? (plans.data ?? []).find(p => p.id === planId) : null;
  const planDishList = useQuery<any[]>(() => planId ? planDishes(planId) : Promise.resolve([]), [planId]);

  // effective dish set + servings
  let dishes: { recipe_id?: string; custom_name?: string; servings?: number }[] = [];
  let people = Number(servings) || 0;
  if (plan) {
    dishes = (planDishList.data ?? []).map((d: any) => ({ recipe_id: d.recipe_id, custom_name: d.custom_name }));
    people = people || Number(plan.expected_people) || 0;
  } else {
    dishes = recipeIds.map(id => ({ recipe_id: id }));
  }

  const reqs = useQuery<any[]>(() =>
    dishes.some(d => d.recipe_id) && people > 0
      ? mealRequirements(dishes, people)
      : Promise.resolve([]),
    [JSON.stringify(dishes.map(d => d.recipe_id)), people, planId]);

  const effectiveReqs = (reqs.data ?? []).map(r => ({
    ...r,
    finalQty: qtyEdits[r.item_id] !== undefined ? Number(qtyEdits[r.item_id]) : r.required,
  }));
  const hasShortage = effectiveReqs.some(r => r.finalQty > r.available + 1e-9);
  const dishNames = dishes.map(d =>
    (recipes.data ?? []).find(r => r.id === d.recipe_id)?.name ?? d.custom_name ?? '?').join(', ');

  const confirm = async () => {
    if (!effectiveReqs.length) { setErr('Select dishes and servings first'); return; }
    if (hasShortage) { setErr('Some ingredients are insufficient — adjust quantities or receive stock first'); return; }
    setBusy(true); setErr('');
    try {
      const mealDate = plan?.meal_date ?? today();
      const mealType = plan?.meal_type ?? 'lunch';
      await mealIssue({
        meal_plan_id: plan?.id,
        name: dishNames || 'Meal',
        meal_date: mealDate, meal_type: mealType,
        planned_servings: people || undefined,
        cook_name: cookName || undefined,
        dishes: dishes.filter(d => d.recipe_id || d.custom_name),
        ingredients: effectiveReqs.filter(r => r.finalQty > 0)
          .map(r => ({ item_id: r.item_id, qty: r.finalQty })),
      });
      setPlanId(null); setRecipeIds([]); setServings(''); setCookName(''); setQtyEdits({});
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Screen>
      <AppHeader title={t('prepareMeal')} />
      <Card>
        <ErrorBox text={err} />
        <Picker label="From meal plan (optional)" value={planId}
          options={(plans.data ?? []).map((p: any) => ({
            id: p.id,
            label: `${fmtDate(p.meal_date)} ${p.meal_type} — ${p.expected_people ?? '?'} ppl (${p.status})`,
          }))}
          onSelect={id => { setPlanId(id === planId ? null : id); setQtyEdits({}); }} placeholder="Ad-hoc meal" />
        {!plan && (
          <>
            <Text style={components.fieldLabelStyle}>Dishes</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
              {(recipes.data ?? []).map((r: any) => {
                const on = recipeIds.includes(r.id);
                return <Chip key={r.id} label={r.name} active={on} color={colors.primaryDark}
                  onPress={() => { setRecipeIds(ids => on ? ids.filter(x => x !== r.id) : [...ids, r.id]); setQtyEdits({}); }} />;
              })}
            </View>
          </>
        )}
        <Field label={t('expectedPeople')} value={servings}
          onChange={v => { setServings(v); setQtyEdits({}); }}
          keyboard="numeric" placeholder={plan ? `plan says ${plan.expected_people ?? '?'}` : 'e.g. 100'} />
        <Field label={t('cookName')} value={cookName} onChange={setCookName} placeholder="optional" />
      </Card>

      {effectiveReqs.length > 0 && (
        <>
          <SectionTitle>{t('ingredients')} — {t('required')} vs {t('available')}</SectionTitle>
          <Card>
            {effectiveReqs.map(r => (
              <View key={r.item_id} style={{ marginBottom: 10 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '700', color: colors.text }}>{r.name}</Text>
                    <Muted>
                      need {fmtQty(r.required)} · have {fmtQty(r.available)} {r.unit_code}
                      {r.shortage > 0 ? ` · SHORT ${fmtQty(r.shortage)}` : ''}
                    </Muted>
                  </View>
                  <TextInput
                    style={[s.qtyEdit, (Number(qtyEdits[r.item_id] ?? r.required) > r.available) && { borderColor: colors.red }]}
                    value={String(qtyEdits[r.item_id] ?? r.required)}
                    onChangeText={v => setQtyEdits(q => ({ ...q, [r.item_id]: v }))}
                    keyboardType="decimal-pad" />
                </Row>
              </View>
            ))}
            {hasShortage && (
              <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.redBg,
                borderRadius: 8, padding: 8, marginBottom: 8 }}>
                <Ionicons name="warning" size={16} color={colors.red} />
                <Text style={{ color: colors.red, marginLeft: 6, flex: 1, fontWeight: '600' }}>
                  {t('insufficient')} — adjust quantities or receive stock first
                </Text>
              </View>
            )}
            <Btn label={busy ? 'Issuing…' : 'Confirm & Issue Ingredients'} icon="checkmark-circle"
              color={hasShortage ? colors.muted : colors.primary}
              onPress={confirm} disabled={busy || hasShortage} />
          </Card>
        </>
      )}
      {!effectiveReqs.length && people > 0 && reqs.loading && <Loading />}
    </Screen>
  );
}

// ======================================================================
// Meal History — cooking/completed meals, complete workflow, delete
// ======================================================================
function HistoryTab() {
  const { t } = useLang();
  const [openMeal, setOpenMeal] = useState<any | null>(null);
  const meals = useQuery<any[]>(() =>
    all(`select * from meals order by meal_date desc, created_at desc limit 200`), []);

  return (
    <Screen>
      {(meals.data ?? []).map(m => (
        <ListRow key={m.id}
          title={m.name}
          sub={`${fmtDate(m.meal_date)} ${m.meal_type ?? ''} · ${m.planned_servings ?? '?'} planned${m.actual_servings ? ` · ${m.actual_servings} served` : ''}`}
          icon={m.status === 'completed' ? 'checkmark-circle' : 'flame'}
          iconColor={m.status === 'completed' ? colors.primary : colors.orange}
          right={<Badge text={(m.status ?? '').toUpperCase()}
            color={m.status === 'completed' ? '#fff' : '#fff'}
            bg={m.status === 'completed' ? colors.primary : colors.orange} />}
          onPress={() => setOpenMeal(m)} />
      ))}
      {!(meals.data ?? []).length && !meals.loading && <Empty text={t('empty')} />}
      {openMeal && <MealDetailModal meal={openMeal} onClose={() => setOpenMeal(null)} />}
    </Screen>
  );
}

function MealDetailModal({ meal, onClose }: { meal: any; onClose: () => void }) {
  const { t } = useLang();
  const [actual, setActual] = useState(meal.actual_servings ? String(meal.actual_servings) : '');
  const [cook, setCook] = useState(meal.cook_name ?? '');
  const [notes, setNotes] = useState('');
  const [returns, setReturns] = useState<Record<string, string>>({});
  const [waste, setWaste] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');

  const consumptions = useQuery<any[]>(() =>
    all(`select mc.*, i.name as item_name, u.code as unit_code
         from meal_consumptions mc join items i on i.id=mc.item_id
         left join units u on u.id=i.unit_id where mc.meal_id=?`, [meal.id]), [meal.id]);
  const dishes = useQuery<any[]>(() =>
    all(`select d.*, r.name as recipe_name from meal_dishes d
         left join recipes r on r.id=d.recipe_id where d.meal_id=?`, [meal.id]), [meal.id]);
  const mealReturns = useQuery<any[]>(() =>
    all(`select mr.*, i.name as item_name from meal_returns mr join items i on i.id=mr.item_id
         where mr.meal_id=?`, [meal.id]), [meal.id]);

  const cons = consumptions.data ?? [];
  const isCooking = meal.status === 'cooking';

  const complete = async () => {
    try {
      await mealComplete(meal.id, {
        actual_servings: Number(actual) || undefined,
        cook_name: cook || undefined, notes: notes || undefined,
        returns: Object.entries(returns).filter(([, v]) => Number(v) > 0)
          .map(([item_id, qty]) => ({ item_id, qty: Number(qty) })),
        wastage: Object.entries(waste).filter(([, v]) => Number(v) > 0)
          .map(([item_id, qty]) => ({ item_id, qty: Number(qty), reason: 'meal waste' })),
      });
      onClose();
    } catch (e: any) { setErr(e?.message ?? 'Failed'); }
  };

  const del = () => {
    Alert.alert('Delete meal?', 'Stock effects will be reversed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => { await mealDelete(meal.id); onClose(); } },
    ]);
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.modalBg}>
        <View style={s.sheet}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Title size={17}>{meal.name}</Title>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity>
          </View>
          <Muted>{fmtDate(meal.meal_date)} · {meal.meal_type} · {meal.status}</Muted>
          {(dishes.data ?? []).length > 0 && (
            <Muted>Dishes: {(dishes.data ?? []).map((d: any) => d.recipe_name ?? d.custom_name).join(', ')}</Muted>
          )}
          <ErrorBox text={err} />

          <SectionTitle>Ingredients used</SectionTitle>
          <Card>
            {cons.map(c => {
              const returnedQty = (mealReturns.data ?? []).filter(r => r.item_id === c.item_id)
                .reduce((s2, r) => s2 + num(r.qty), 0);
              const net = num(c.qty) - returnedQty;
              return (
                <View key={c.id} style={{ marginBottom: 8 }}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Text style={{ fontWeight: '700', color: colors.text, flex: 1 }}>{c.item_name}</Text>
                    <Text style={{ fontWeight: '800', color: colors.text }}>
                      {fmtQty(net)} {c.unit_code}
                    </Text>
                  </Row>
                  {isCooking && (
                    <View style={{ flexDirection: 'row', marginTop: 4 }}>
                      <TextInput style={[s.qtyIn, { flex: 1 }]}
                        placeholder={`Return unused (${c.unit_code})`}
                        value={returns[c.item_id] ?? ''}
                        onChangeText={v => setReturns(r => ({ ...r, [c.item_id]: v }))}
                        keyboardType="decimal-pad" />
                      <TextInput style={[s.qtyIn, { flex: 1, marginLeft: 8 }]}
                        placeholder="Wasted"
                        value={waste[c.item_id] ?? ''}
                        onChangeText={v => setWaste(r => ({ ...r, [c.item_id]: v }))}
                        keyboardType="decimal-pad" />
                    </View>
                  )}
                </View>
              );
            })}
            {!cons.length && <Empty text="No ingredient records" />}
          </Card>

          {isCooking && (
            <Card>
              <Field label={t('expectedPeople') + ' → ' + t('servings')} value={actual}
                onChange={setActual} keyboard="numeric" placeholder={String(meal.planned_servings ?? '')} />
              <Field label={t('cookName')} value={cook} onChange={setCook} />
              <Field label={t('notesLbl')} value={notes} onChange={setNotes} multiline />
              <Btn label="Complete Meal" icon="checkmark-circle" onPress={complete} />
            </Card>
          )}
          <Btn outline label={t('delete')} icon="trash-outline" color={colors.red} onPress={del} />
        </View>
      </View>
    </Modal>
  );
}

// ======================================================================
// Weekly Menu Templates — recurring menu for each day of week
// ======================================================================
function WeeklyTemplatesTab() {
  const nav = useNavigation<any>();
  const templates = useQuery<any[]>(() => listWeeklyTemplates(), []);
  const [showForm, setShowForm] = useState(false);
  const [editTemplate, setEditTemplate] = useState<any | null>(null);

  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Btn small label="+ New Template" icon="add" onPress={() => { setEditTemplate(null); setShowForm(true); }} />
      </View>
      {(templates.data ?? []).map(t => (
        <ListRow key={t.id}
          title={t.name}
          sub="Recurring weekly menu"
          icon="calendar-outline" iconColor={colors.primary}
          onPress={() => nav.navigate('WeeklyTemplateEdit', { id: t.id })} />
      ))}
      {!(templates.data ?? []).length && !templates.loading && <Empty text="No weekly menu templates" />}
      {showForm && (
        <Modal visible transparent animationType="slide">
          <View style={s.modalBg}>
            <View style={s.sheet}>
              <Title size={17}>Create Weekly Menu Template</Title>
              <Field label="Template name" placeholder="e.g. Standard Menu" onChangeText={(v: string) => setEditTemplate({ name: v })} />
              <View style={{ flexDirection: 'row', marginTop: 16 }}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Btn label="Create" onPress={async () => {
                    if (editTemplate?.name) {
                      const id = await createWeeklyTemplate(editTemplate.name);
                      setShowForm(false);
                      nav.navigate('WeeklyTemplateEdit', { id });
                    }
                  }} />
                </View>
                <View style={{ flex: 1 }}>
                  <Btn outline label="Cancel" onPress={() => setShowForm(false)} />
                </View>
              </View>
            </View>
          </View>
        </Modal>
      )}
    </Screen>
  );
}

export function WeeklyTemplateEditScreen({ route }: any) {
  const nav = useNavigation<any>();
  const { id } = route.params;
  const template = useQuery<any>(() => getWeeklyTemplate(id), [id]);
  const templateMeals = useQuery<any[]>(() => getWeeklyTemplateMeals(id), [id]);
  const [selectedDay, setSelectedDay] = useState(1); // 1 = Monday
  const [selectedMealType, setSelectedMealType] = useState('lunch');
  const [showMealForm, setShowMealForm] = useState(false);
  const [editMeal, setEditMeal] = useState<any | null>(null);
  const [applyDate, setApplyDate] = useState('');
  const [showApplyPicker, setShowApplyPicker] = useState(false);

  const DAYS = [
    { value: 0, label: 'Sunday' },
    { value: 1, label: 'Monday' },
    { value: 2, label: 'Tuesday' },
    { value: 3, label: 'Wednesday' },
    { value: 4, label: 'Thursday' },
    { value: 5, label: 'Friday' },
    { value: 6, label: 'Saturday' },
  ];

  const currentMeal = (templateMeals.data ?? []).find(
    m => m.day_of_week === selectedDay && m.meal_type === selectedMealType
  );
  const currentDishes = useQuery<any[]>(() => currentMeal ? getWeeklyTemplateDishes(currentMeal.id) : Promise.resolve([]), [currentMeal?.id]);
  const recipes = useQuery<any[]>(() => listRecipes(), []);

  const saveMeal = async (expectedPeople: number, notes: string, dishes: any[]) => {
    await saveWeeklyTemplateMeal(id, selectedDay, selectedMealType, expectedPeople, notes);
    if (currentMeal) {
      await saveWeeklyTemplateDishes(currentMeal.id, dishes);
    }
  };

  const applyTemplate = async () => {
    if (!applyDate) return;
    Alert.alert('Apply Template', 'This will create meal plans for the week starting from this date. Existing plans for those dates will be replaced.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Apply', style: 'destructive', onPress: async () => {
        await applyWeeklyTemplateToDate(id, applyDate);
        Alert.alert('Success', 'Weekly menu template applied successfully');
        nav.goBack();
      }},
    ]);
  };

  if (!template.data) return <Screen><Loading /></Screen>;

  return (
    <Screen>
      <AppHeader title={template.data.name} onBack />
      
      <Card>
        <Text style={{ fontWeight: '700', marginBottom: 8 }}>Select Day</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
          {DAYS.map(d => (
            <Chip key={d.value} label={d.label} active={selectedDay === d.value}
              onPress={() => setSelectedDay(d.value)} />
          ))}
        </View>
        
        <Text style={{ fontWeight: '700', marginBottom: 8 }}>Meal Type</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 }}>
          {MEAL_TYPES.map(mt => (
            <Chip key={mt} label={mt[0].toUpperCase() + mt.slice(1)} active={selectedMealType === mt}
              onPress={() => setSelectedMealType(mt)} />
          ))}
        </View>
      </Card>

      {currentMeal ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '800', color: colors.text }}>
              {DAYS.find(d => d.value === selectedDay)?.label} · {selectedMealType}
{' '}
            </Text>
            <TouchableOpacity onPress={() => { setEditMeal(currentMeal); setShowMealForm(true); }}>
              <Ionicons name="create-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
          </Row>
          <Muted>Expected: {currentMeal.expected_people} people</Muted>
          {(currentDishes.data ?? []).map((d: any) => (
            <Text key={d.id} style={{ color: colors.text, marginTop: 4 }}>
              • {d.recipe_name ?? d.custom_name}
            </Text>
          ))}
          {!(currentDishes.data ?? []).length && <Muted>No dishes set</Muted>}
        </Card>
      ) : (
        <Card>
          <Muted>No meal planned for this day and meal type</Muted>
          <Btn small outline label="+ Add Meal" icon="add" onPress={() => { setEditMeal(null); setShowMealForm(true); }} />
        </Card>
      )}

      <SectionTitle>Actions</SectionTitle>
      <Card>
        <Field label="Apply template starting from" value={applyDate} onChange={setApplyDate} placeholder="YYYY-MM-DD" />
        <Btn label="Apply to Calendar" icon="calendar-outline" onPress={applyTemplate} />
      </Card>

      {showMealForm && (
        <WeeklyMealForm
          templateId={id}
          dayOfWeek={selectedDay}
          mealType={selectedMealType}
          meal={editMeal}
          recipes={recipes.data ?? []}
          onClose={() => { setShowMealForm(false); setEditMeal(null); }}
          onSave={saveMeal}
        />
      )}

      {showApplyPicker && (
        <DateTimePicker
          value={applyDate ? new Date(applyDate + 'T00:00:00') : new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(event, selectedDate) => {
            if (selectedDate) {
              setApplyDate(selectedDate.toISOString().slice(0, 10));
            }
            setShowApplyPicker(false);
          }}
        />
      )}
    </Screen>
  );
}

function WeeklyMealForm({ templateId, dayOfWeek, mealType, meal, recipes, onClose, onSave }: any) {
  const [people, setPeople] = useState(meal?.expected_people ? String(meal.expected_people) : '100');
  const [notes, setNotes] = useState(meal?.notes ?? '');
  const [dishes, setDishes] = useState<{ recipe_id?: string; custom_name?: string }[]>([]);
  const [custom, setCustom] = useState('');

  useQuery(async () => {
    if (meal) {
      const dishData = await getWeeklyTemplateDishes(meal.id);
      setDishes(dishData.map((d: any) => ({ recipe_id: d.recipe_id, custom_name: d.custom_name })));
    }
  }, [meal?.id]);

  const toggleRecipe = (id: string) =>
    setDishes(ds => ds.some(d => d.recipe_id === id)
      ? ds.filter(d => d.recipe_id !== id)
      : [...ds, { recipe_id }]);

  const save = async () => {
    const allDishes = [...dishes, ...(custom.trim() ? [{ custom_name: custom.trim() }] : [])];
    await onSave(Number(people) || 100, notes, allDishes);
    onClose();
  };

  return (
    <Modal visible transparent animationType="slide">
      <View style={s.modalBg}>
        <View style={s.sheet}>
          <Title size={17}>{meal ? 'Edit' : 'Add'} Meal</Title>
          <Field label="Expected people" value={people} onChange={setPeople} keyboard="numeric" />
          <Field label="Notes" value={notes} onChange={setNotes} multiline />
          <Text style={components.fieldLabelStyle}>Dishes</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 }}>
            {recipes.map((r: any) => {
              const on = dishes.some(d => d.recipe_id === r.id);
              return <Chip key={r.id} label={r.name} active={on} onPress={() => toggleRecipe(r.id)} />;
            })}
          </View>
          {dishes.map((d, i) => (
            <Row key={i} style={{ justifyContent: 'space-between' }}>
              <Text>{recipes.find((r: any) => r.id === d.recipe_id)?.name ?? d.custom_name}</Text>
              <TouchableOpacity onPress={() => setDishes(ds => ds.filter((_, j) => j !== i))}>
                <Ionicons name="close-circle" size={18} color={colors.red} />
              </TouchableOpacity>
            </Row>
          ))}
          <Field label="Custom dish" value={custom} onChange={setCustom} placeholder="e.g. Salad" />
          <View style={{ flexDirection: 'row', marginTop: 16 }}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Btn label="Save" onPress={save} />
            </View>
            <View style={{ flex: 1 }}>
              <Btn outline label="Cancel" onPress={onClose} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const components = { fieldLabelStyle: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 5 } as any };
const s = StyleSheet.create({
  tabs: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 12,
    padding: 4, marginBottom: 10, borderWidth: 1, borderColor: colors.border },
  tab: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: 'center' },
  tabOn: { backgroundColor: colors.primary },
  tabText: { fontSize: 12, fontWeight: '700', color: colors.muted },
  dateNav: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  dateBtn: { padding: 6 },
  dateText: { fontSize: 16, fontWeight: '800', color: colors.primaryDark, marginHorizontal: 8 },
  miniBtn: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 16, maxHeight: '85%', paddingBottom: 30 },
  qtyEdit: { borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 6, width: 80, fontSize: 14,
    backgroundColor: colors.card, color: colors.text, textAlign: 'center' },
  qtyIn: { borderWidth: 1, borderColor: colors.border, borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 7, fontSize: 13,
    backgroundColor: colors.card, color: colors.text },
});
