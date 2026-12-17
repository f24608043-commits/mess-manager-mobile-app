// Entity types mirroring the Postgres schema (snake_case as returned by API).

export interface User {
  id: string;
  org_id: string;
  username: string;
  email?: string | null;
  display_name: string;
  role: "admin" | "storekeeper" | "cook" | "accountant" | "auditor";
  is_active: boolean;
}

export interface Org {
  id: string;
  name: string;
  currency: string;
  locale?: string;
  settings?: Record<string, unknown>;
}

export interface Category {
  id: string;
  org_id: string;
  type: "item" | "expense";
  name: string;
  name_ur?: string | null;
  parent_id?: string | null;
}

export interface Unit {
  id: string;
  org_id?: string | null;
  code: string;
  name: string;
  name_ur?: string | null;
  base_unit?: string | null;
  conversion_factor?: number | null;
}

export interface Warehouse {
  id: string;
  org_id: string;
  name: string;
  name_ur?: string | null;
  type: "store" | "kitchen" | "other";
  is_active: boolean;
}

export interface Item {
  id: string;
  org_id: string;
  name: string;
  name_ur?: string | null;
  category_id?: string | null;
  unit_id?: string | null;
  min_stock: number;
  storage_location?: string | null;
  warehouse_id?: string | null;
  image_url?: string | null;
  tracks_expiry?: boolean;
  is_active: boolean;
  created_at?: string;
  // joined / computed fields (from /api/items)
  category_name?: string;
  category_name_ur?: string;
  unit_code?: string;
  unit_name?: string;
  unit_name_ur?: string;
  qty?: number;
  avg_cost?: number;
  stock_value?: number;
}

export interface StockBalance {
  item_id: string;
  warehouse_id: string;
  qty: number;
  avg_cost: number;
  updated_at?: string;
  warehouse_name?: string;
}

export interface StockMovement {
  id: string;
  org_id: string;
  item_id: string;
  warehouse_id: string;
  type: string;
  qty: number; // signed
  unit_cost?: number | null;
  ref_type?: string | null;
  ref_id?: string | null;
  note?: string | null;
  user_id?: string | null;
  occurred_at: string;
  created_at?: string;
  warehouse_name?: string;
  user_name?: string;
}

export interface Supplier {
  id: string;
  org_id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  is_active: boolean;
}

export interface Purchase {
  id: string;
  org_id: string;
  invoice_no: string;
  supplier_id?: string | null;
  purchase_date: string;
  subtotal: number;
  transport: number;
  discount: number;
  total: number;
  amount_paid: number;
  status: "unpaid" | "partial" | "paid" | "cancelled";
  notes?: string | null;
  created_at?: string;
  supplier_name?: string;
  item_count?: number;
}

export interface PurchaseItem {
  id: string;
  purchase_id: string;
  item_id: string;
  qty: number;
  unit_id?: string | null;
  unit_price: number;
  total: number;
  item_name?: string;
  unit_code?: string;
}

export interface SupplierPayment {
  id: string;
  org_id: string;
  supplier_id: string;
  purchase_id?: string | null;
  amount: number;
  method: string;
  paid_at?: string;
  note?: string | null;
  created_at?: string;
  supplier_name?: string;
}

export interface StockIssue {
  id: string;
  org_id: string;
  warehouse_id: string;
  purpose: string;
  recipient?: string | null;
  issued_by?: string | null;
  issued_at?: string;
  note?: string | null;
  created_at?: string;
  warehouse_name?: string;
  items?: StockIssueItem[];
}

export interface StockIssueItem {
  id: string;
  issue_id: string;
  item_id: string;
  qty: number;
  item_name?: string;
  unit_code?: string;
}

export interface Wastage {
  id: string;
  org_id: string;
  item_id: string;
  warehouse_id: string;
  qty: number;
  reason?: string | null;
  wastage_date: string;
  unit_cost?: number | null;
  value?: number | null;
  created_at?: string;
  item_name?: string;
  unit_code?: string;
  warehouse_name?: string;
}

export interface StockAdjustment {
  id: string;
  org_id: string;
  item_id: string;
  warehouse_id: string;
  system_qty: number;
  actual_qty: number;
  difference: number;
  reason?: string | null;
  status: "pending" | "approved" | "rejected";
  requested_by?: string | null;
  approved_by?: string | null;
  decided_at?: string | null;
  created_at?: string;
  item_name?: string;
  unit_code?: string;
  warehouse_name?: string;
  requested_by_name?: string;
  approved_by_name?: string;
}

export interface StockTransfer {
  id: string;
  org_id: string;
  item_id: string;
  from_warehouse_id: string;
  to_warehouse_id: string;
  qty: number;
  status: "pending" | "approved" | "completed" | "cancelled";
  note?: string | null;
  created_at?: string;
  completed_at?: string | null;
  item_name?: string;
  from_warehouse_name?: string;
  to_warehouse_name?: string;
}

export interface Recipe {
  id: string;
  org_id: string;
  name: string;
  name_ur?: string | null;
  meal_type?: string | null;
  base_servings: number;
  notes?: string | null;
  is_active: boolean;
  ingredients?: RecipeIngredient[];
}

export interface RecipeIngredient {
  id?: string;
  recipe_id?: string;
  item_id: string;
  qty: number;
  item_name?: string;
  unit_code?: string;
  name?: string;
  name_ur?: string;
}

export interface MealPlan {
  id: string;
  org_id: string;
  recipe_id?: string | null;
  custom_name?: string | null;
  meal_date: string;
  meal_type: string;
  planned_servings?: number | null;
  status: "planned" | "preparing" | "completed" | "cancelled";
  warehouse_id?: string | null;
  created_at?: string;
  recipe_name?: string;
}

export interface Meal {
  id: string;
  org_id: string;
  meal_plan_id?: string | null;
  recipe_id?: string | null;
  name: string;
  meal_date: string;
  meal_type: string;
  planned_servings?: number | null;
  actual_servings?: number | null;
  status: "planned" | "preparing" | "completed" | "cancelled";
  cook_name?: string | null;
  warehouse_id?: string | null;
  cooking_expense: number;
  ingredient_cost: number;
  total_cost: number;
  waste_qty?: number | null;
  waste_cost?: number | null;
  created_at?: string;
  completed_at?: string | null;
  recipe_name?: string;
}

export interface MealConsumption {
  id: string;
  meal_id: string;
  item_id: string;
  qty: number;
  unit_cost: number;
  item_name?: string;
  unit_code?: string;
}

export interface MealReturn {
  id: string;
  meal_id: string;
  item_id: string;
  qty: number;
  unit_cost: number;
  item_name?: string;
}

export interface Expense {
  id: string;
  org_id: string;
  category_id?: string | null;
  amount: number;
  expense_date: string;
  method: string;
  description?: string | null;
  created_at?: string;
  category_name?: string;
}

export interface Budget {
  id: string;
  org_id: string;
  month: string; // YYYY-MM-DD (first of month)
  amount: number;
}

export interface Notification {
  id: string;
  org_id: string;
  user_id?: string | null;
  type: string;
  title: string;
  body?: string | null;
  read: boolean;
  created_at?: string;
}

export interface AuditLog {
  id: string;
  org_id: string;
  user_id?: string | null;
  action: string;
  entity: string;
  entity_id?: string | null;
  payload?: Record<string, unknown> | null;
  created_at?: string;
  user_name?: string;
}

export interface SyncQueueItem {
  key: string; // client uuid / idempotency key
  op: string;
  payload: Record<string, unknown>;
  created_at: string;
  status: "pending" | "failed" | "applied";
  error?: string | null;
  attempts?: number;
}

export interface DashboardData {
  period: string;
  from: string;
  to: string;
  stock_value: number;
  item_count: number;
  low_stock_count: number;
  meal_cost_period: number;
  servings_period: number;
  expenses_period: number;
  purchases_period: number;
  pending_payments: number;
  people_served_today: number;
  todays_meals: Meal[];
  stock_alerts: Array<{
    id: string; name: string; name_ur?: string | null;
    min_stock: number; unit_code?: string; qty: number;
  }>;
}

export interface CalcMealResult {
  recipe: { id: string; name: string; name_ur?: string | null; meal_type?: string | null; base_servings: number };
  servings: number;
  scale: number;
  ingredients: Array<{
    item_id: string; name: string; name_ur?: string | null;
    unit_code?: string; unit_name?: string;
    required: number; available: number;
    unit_cost: number; cost: number; enough: boolean; short_by: number;
  }>;
  estimated_cost: number;
  cost_per_person: number;
  all_available: boolean;
}

export interface ShoppingListRow {
  item_id: string;
  name: string;
  name_ur?: string | null;
  unit_code?: string;
  qty: number;
  min_stock?: number;
  buy_qty?: number;
  last_price?: number | null;
  est_cost?: number | null;
}
