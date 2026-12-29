// ============================================================================
// Synchronization Schema Registry
// ============================================================================
// Centralized schema definition for all synchronized tables.
// Validates both incoming and outgoing data against known schemas.
// Provides migration strategy for old outbox payloads.

export interface TableSchema {
  tableName: string;
  // Columns that exist in both SQLite and Supabase (business data)
  uploadColumns: string[];
  // Columns to download from Supabase (includes sync metadata)
  downloadColumns: string[];
  // Columns that exist only in SQLite (local-only, never sync)
  localOnlyColumns: string[];
  // Columns that exist only in Supabase (server metadata, never download)
  serverOnlyColumns: string[];
  // Primary key column(s)
  primaryKey: string | string[];
  // Parent tables (must sync before this table)
  parents?: string[];
  // Child tables (must sync after this table)
  children?: string[];
}

// Schema registry for all synchronized tables
export const SYNC_SCHEMA: Record<string, TableSchema> = {
  categories: {
    tableName: 'categories',
    uploadColumns: ['id', 'type', 'name', 'name_ur', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'type', 'name', 'name_ur', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  units: {
    tableName: 'units',
    uploadColumns: ['id', 'code', 'name', 'name_ur', 'base_unit', 'conversion_factor', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'code', 'name', 'name_ur', 'base_unit', 'conversion_factor', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  warehouses: {
    tableName: 'warehouses',
    uploadColumns: ['id', 'name', 'name_ur', 'is_active', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'name', 'name_ur', 'is_active', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  items: {
    tableName: 'items',
    uploadColumns: ['id', 'name', 'name_ur', 'category_id', 'unit_id', 'min_stock', 'preferred_stock', 'storage_location', 'expiry_date', 'notes', 'pack_factor', 'pack_label', 'image_uri', 'is_active', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'name', 'name_ur', 'category_id', 'unit_id', 'min_stock', 'preferred_stock', 'storage_location', 'expiry_date', 'notes', 'pack_factor', 'pack_label', 'image_uri', 'is_active', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['categories', 'units'],
  },
  recipes: {
    tableName: 'recipes',
    uploadColumns: ['id', 'name', 'name_ur', 'meal_type', 'base_servings', 'instructions', 'notes', 'image_uri', 'is_active', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'name', 'name_ur', 'meal_type', 'base_servings', 'instructions', 'notes', 'image_uri', 'is_active', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  recipe_ingredients: {
    tableName: 'recipe_ingredients',
    uploadColumns: ['id', 'recipe_id', 'item_id', 'qty', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'recipe_id', 'item_id', 'qty', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['recipes', 'items'],
  },
  weekly_menu_templates: {
    tableName: 'weekly_menu_templates',
    uploadColumns: ['id', 'name', 'is_active', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'name', 'is_active', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  weekly_menu_template_meals: {
    tableName: 'weekly_menu_template_meals',
    uploadColumns: ['id', 'template_id', 'day_of_week', 'meal_type', 'expected_people', 'notes', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'template_id', 'day_of_week', 'meal_type', 'expected_people', 'notes', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['weekly_menu_templates'],
  },
  weekly_menu_template_dishes: {
    tableName: 'weekly_menu_template_dishes',
    uploadColumns: ['id', 'template_meal_id', 'recipe_id', 'custom_name', 'sort_order', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'template_meal_id', 'recipe_id', 'custom_name', 'sort_order', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['weekly_menu_template_meals', 'recipes'],
  },
  meal_plans: {
    tableName: 'meal_plans',
    uploadColumns: ['id', 'meal_date', 'meal_type', 'expected_people', 'notes', 'status', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'meal_date', 'meal_type', 'expected_people', 'notes', 'status', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  meal_plan_dishes: {
    tableName: 'meal_plan_dishes',
    uploadColumns: ['id', 'plan_id', 'recipe_id', 'custom_name', 'sort_order', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'plan_id', 'recipe_id', 'custom_name', 'sort_order', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['meal_plans', 'recipes'],
  },
  meal_plan_overrides: {
    tableName: 'meal_plan_overrides',
    uploadColumns: ['id', 'mess_code', 'meal_date', 'meal_type', 'is_override', 'notes', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'mess_code', 'meal_date', 'meal_type', 'is_override', 'notes', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  receipts: {
    tableName: 'receipts',
    uploadColumns: ['id', 'receipt_no', 'received_from', 'receipt_type', 'received_at', 'notes', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'receipt_no', 'received_from', 'receipt_type', 'received_at', 'notes', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
  receipt_items: {
    tableName: 'receipt_items',
    uploadColumns: ['id', 'receipt_id', 'item_id', 'qty'],
    downloadColumns: ['id', 'receipt_id', 'item_id', 'qty', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['receipts', 'items'],
  },
  stock_issues: {
    tableName: 'stock_issues',
    uploadColumns: ['id', 'warehouse_id', 'purpose', 'issued_to', 'issued_by', 'issued_at', 'note', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'warehouse_id', 'purpose', 'issued_to', 'issued_by', 'issued_at', 'note', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['warehouses'],
  },
  stock_issue_items: {
    tableName: 'stock_issue_items',
    uploadColumns: ['id', 'issue_id', 'item_id', 'qty'],
    downloadColumns: ['id', 'issue_id', 'item_id', 'qty', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['stock_issues', 'items'],
  },
  stock_movements: {
    tableName: 'stock_movements',
    uploadColumns: ['id', 'item_id', 'warehouse_id', 'type', 'qty', 'ref_type', 'ref_id', 'note', 'occurred_at', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'item_id', 'warehouse_id', 'type', 'qty', 'ref_type', 'ref_id', 'note', 'occurred_at', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['items', 'warehouses'],
  },
  wastage: {
    tableName: 'wastage',
    uploadColumns: ['id', 'item_id', 'warehouse_id', 'qty', 'reason', 'wastage_date', 'created_at'],
    downloadColumns: ['id', 'item_id', 'warehouse_id', 'qty', 'reason', 'wastage_date', 'mess_code', 'deleted_at', 'server_seq', 'created_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['items', 'warehouses'],
  },
  stock_adjustments: {
    tableName: 'stock_adjustments',
    uploadColumns: ['id', 'item_id', 'warehouse_id', 'system_qty', 'actual_qty', 'difference', 'reason', 'created_at'],
    downloadColumns: ['id', 'item_id', 'warehouse_id', 'system_qty', 'actual_qty', 'difference', 'reason', 'mess_code', 'deleted_at', 'server_seq', 'created_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['items', 'warehouses'],
  },
  stock_transfers: {
    tableName: 'stock_transfers',
    uploadColumns: ['id', 'item_id', 'from_warehouse_id', 'to_warehouse_id', 'qty', 'note', 'created_at', 'completed_at'],
    downloadColumns: ['id', 'item_id', 'from_warehouse_id', 'to_warehouse_id', 'qty', 'note', 'created_at', 'completed_at', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['items', 'warehouses'],
  },
  meals: {
    tableName: 'meals',
    uploadColumns: ['id', 'meal_plan_id', 'name', 'meal_date', 'meal_type', 'planned_servings', 'actual_servings', 'status', 'cook_name', 'notes', 'created_at', 'completed_at'],
    downloadColumns: ['id', 'meal_plan_id', 'name', 'meal_date', 'meal_type', 'planned_servings', 'actual_servings', 'status', 'cook_name', 'notes', 'created_at', 'completed_at', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['meal_plans'],
  },
  meal_dishes: {
    tableName: 'meal_dishes',
    uploadColumns: ['id', 'meal_id', 'recipe_id', 'custom_name', 'sort_order'],
    downloadColumns: ['id', 'meal_id', 'recipe_id', 'custom_name', 'sort_order', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['meals', 'recipes'],
  },
  meal_consumptions: {
    tableName: 'meal_consumptions',
    uploadColumns: ['id', 'meal_id', 'item_id', 'qty'],
    downloadColumns: ['id', 'meal_id', 'item_id', 'qty', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['meals', 'items'],
  },
  meal_returns: {
    tableName: 'meal_returns',
    uploadColumns: ['id', 'meal_id', 'item_id', 'qty'],
    downloadColumns: ['id', 'meal_id', 'item_id', 'qty', 'mess_code', 'deleted_at', 'server_seq'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
    parents: ['meals', 'items'],
  },
  notes: {
    tableName: 'notes',
    uploadColumns: ['id', 'title', 'body', 'category', 'priority', 'pinned', 'done', 'item_id', 'ref_type', 'ref_id', 'reminder_at', 'photo_uri', 'created_at', 'updated_at'],
    downloadColumns: ['id', 'title', 'body', 'category', 'priority', 'pinned', 'done', 'item_id', 'ref_type', 'ref_id', 'reminder_at', 'photo_uri', 'mess_code', 'deleted_at', 'server_seq', 'created_at', 'updated_at'],
    localOnlyColumns: [],
    serverOnlyColumns: ['mess_code', 'deleted_at', 'server_seq'],
    primaryKey: 'id',
  },
};

/**
 * Get valid upload columns for a table (excludes local-only and server-only columns)
 */
export function getUploadColumns(tableName: string): string[] {
  const schema = SYNC_SCHEMA[tableName];
  if (!schema) return [];
  return schema.uploadColumns;
}

/**
 * Get valid download columns for a table (excludes server-only metadata)
 */
export function getDownloadColumns(tableName: string): string[] {
  const schema = SYNC_SCHEMA[tableName];
  if (!schema) return [];
  return schema.downloadColumns.filter(col => !schema.serverOnlyColumns.includes(col));
}

/**
 * Validate and repair an outbox payload against current schema
 * Removes obsolete fields while preserving valid business data
 */
export function repairPayload(tableName: string, payload: Record<string, any>): Record<string, any> {
  const schema = SYNC_SCHEMA[tableName];
  if (!schema) return payload;

  const repaired: Record<string, any> = {};
  
  // Keep only valid upload columns
  for (const col of schema.uploadColumns) {
    if (col in payload && payload[col] !== undefined) {
      repaired[col] = payload[col];
    }
  }
  
  // Always preserve primary key
  const pk = Array.isArray(schema.primaryKey) ? schema.primaryKey[0] : schema.primaryKey;
  if (pk in payload && payload[pk]) {
    repaired[pk] = payload[pk];
  }
  
  return repaired;
}

/**
 * Check if a column is valid for upload
 */
export function isValidUploadColumn(tableName: string, column: string): boolean {
  const schema = SYNC_SCHEMA[tableName];
  if (!schema) return false;
  return schema.uploadColumns.includes(column);
}

/**
 * Get parent tables for dependency ordering
 */
export function getParentTables(tableName: string): string[] {
  const schema = SYNC_SCHEMA[tableName];
  return schema?.parents || [];
}

/**
 * Get child tables for dependency ordering
 */
export function getChildTables(tableName: string): string[] {
  const schema = SYNC_SCHEMA[tableName];
  return schema?.children || [];
}
