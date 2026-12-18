import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { I18nManager, DevSettings } from 'react-native';
import { settingGet, settingSet } from './db';

// ============================================================================
// Lightweight EN/UR i18n. `lang` is persisted in app_settings. Switching to
// Urdu forces RTL layout (I18nManager) and reloads the JS bundle so every
// flexDirection flips automatically.
// ============================================================================

export type Lang = 'en' | 'ur';

const DICT: Record<string, { en: string; ur: string }> = {
  appName: { en: 'Masjid Mess Manager', ur: 'مسجد میس مینیجر' },
  greeting: { en: 'Assalam-o-Alaikum!', ur: 'السلام علیکم!' },
  home: { en: 'Home', ur: 'ہوم' },
  stock: { en: 'Stock', ur: 'اسٹاک' },
  activity: { en: 'Activity', ur: 'سرگرمی' },
  meals: { en: 'Meals', ur: 'کھانے' },
  notes: { en: 'Notes', ur: 'نوٹس' },
  settings: { en: 'Settings', ur: 'ترتیبات' },
  save: { en: 'Save', ur: 'محفوظ کریں' },
  cancel: { en: 'Cancel', ur: 'منسوخ' },
  delete: { en: 'Delete', ur: 'حذف کریں' },
  edit: { en: 'Edit', ur: 'ترمیم' },
  add: { en: 'Add', ur: 'شامل کریں' },
  search: { en: 'Search…', ur: 'تلاش…' },
  done: { en: 'Done', ur: 'ہو گیا' },
  today: { en: 'Today', ur: 'آج' },
  all: { en: 'All', ur: 'سب' },
  received: { en: 'Received', ur: 'وصول' },
  used: { en: 'Used', ur: 'استعمال' },
  lowStock: { en: 'Low Stock', ur: 'کم اسٹاک' },
  outOfStock: { en: 'Out of Stock', ur: 'اسٹاک ختم' },
  available: { en: 'Available', ur: 'دستیاب' },
  quantity: { en: 'Quantity', ur: 'مقدار' },
  unit: { en: 'Unit', ur: 'اکائی' },
  category: { en: 'Category', ur: 'قسم' },
  name: { en: 'Name', ur: 'نام' },
  notesLbl: { en: 'Notes', ur: 'نوٹس' },
  date: { en: 'Date', ur: 'تاریخ' },
  viewAll: { en: 'View All', ur: 'سب دیکھیں' },
  quickActions: { en: 'Quick Actions', ur: 'فوری کارروائیاں' },
  receiveStock: { en: 'Receive Stock', ur: 'اسٹاک وصول کریں' },
  useStock: { en: 'Use Stock', ur: 'اسٹاک استعمال کریں' },
  planMeal: { en: 'Plan Meal', ur: 'کھانا پلان کریں' },
  addNote: { en: 'Add Note', ur: 'نوٹ لکھیں' },
  todaysMenu: { en: "Today's Menu", ur: 'آج کا مینیو' },
  lowStockAlerts: { en: 'Low Stock Alerts', ur: 'کم اسٹاک الرٹ' },
  recentActivity: { en: 'Recent Stock Activity', ur: 'حالیہ اسٹاک سرگرمی' },
  importantNotes: { en: 'Important Notes', ur: 'اہم نوٹس' },
  reminders: { en: 'Upcoming Reminders', ur: 'آنے والی یاد دہانیاں' },
  rationOverview: { en: 'Ration Stock Overview', ur: 'راشن اسٹاک جائزہ' },
  availableRations: { en: 'Available Ration Items', ur: 'دستیاب راشن اشیاء' },
  receivedToday: { en: 'Received Today', ur: 'آج موصول' },
  usedToday: { en: 'Used Today', ur: 'آج استعمال' },
  plannedMeals: { en: 'Planned Meals', ur: 'منصوبہ بند کھانے' },
  completedMeals: { en: 'Completed Meals', ur: 'مکمل کھانے' },
  servingsToday: { en: 'Servings Today', ur: 'آج کے کھانے' },
  pendingReminders: { en: 'Pending Reminders', ur: 'زیر التوا یاد دہانیاں' },
  totalItems: { en: 'Total Items', ur: 'کل اشیاء' },
  inStock: { en: 'In Stock', ur: 'اسٹاک میں' },
  breakfast: { en: 'Breakfast', ur: 'ناشتہ' },
  lunch: { en: 'Lunch', ur: 'دوپہر کا کھانا' },
  dinner: { en: 'Dinner', ur: 'رات کا کھانا' },
  tea: { en: 'Tea', ur: 'چائے' },
  snacks: { en: 'Snacks', ur: 'ناشتہ' },
  confirm: { en: 'Confirm', ur: 'تصدیق کریں' },
  back: { en: 'Back', ur: 'واپس' },
  next: { en: 'Next', ur: 'آگے' },
  previous: { en: 'Previous', ur: 'پچھلا' },
  close: { en: 'Close', ur: 'بند کریں' },
  language: { en: 'Language', ur: 'زبان' },
  english: { en: 'English', ur: 'انگریزی' },
  urdu: { en: 'Urdu', ur: 'اردو' },
  messName: { en: 'Mess Name', ur: 'میس کا نام' },
  defaultPeople: { en: 'Default People', ur: 'پہلے سے طے شدہ افراد' },
  backup: { en: 'Backup & Restore', ur: 'بیک اپ اور بحالی' },
  reports: { en: 'Reports', ur: 'رپورٹیں' },
  categories: { en: 'Categories', ur: 'اقسام' },
  units: { en: 'Units', ur: 'اکائیاں' },
  warehouses: { en: 'Storage Locations', ur: 'ذخیرہ گاہیں' },
  pinLock: { en: 'PIN Lock', ur: 'پن لاک' },
  enterPin: { en: 'Enter PIN', ur: 'پن درج کریں' },
  setPin: { en: 'Set PIN', ur: 'پن لگائیں' },
  removePin: { en: 'Remove PIN', ur: 'پن ہٹائیں' },
  wrongPin: { en: 'Wrong PIN', ur: 'غلط پن' },
  unlock: { en: 'Unlock', ur: 'کھولیں' },
  resetData: { en: 'Reset App Data', ur: 'ڈیٹا ری سیٹ' },
  sampleData: { en: 'Load Sample Data', ur: 'نمونہ ڈیٹا' },
  about: { en: 'About', ur: 'تعارف' },
  empty: { en: 'Nothing here yet', ur: 'ابھی کچھ نہیں' },
  insufficient: { en: 'Not enough stock', ur: 'اسٹاک کافی نہیں' },
  remaining: { en: 'Remaining', ur: 'باقی' },
  required: { en: 'Required', ur: 'مطلوبہ' },
  purpose: { en: 'Purpose', ur: 'مقصد' },
  issuedTo: { en: 'Issued To', ur: 'کنہیں دیا گیا' },
  receivedFrom: { en: 'Received From', ur: 'کنہیں موصول' },
  receiptType: { en: 'Receipt Type', ur: 'وصولی کی قسم' },
  reason: { en: 'Reason', ur: 'وجہ' },
  actualQty: { en: 'Actual Quantity', ur: 'اصل مقدار' },
  recordedQty: { en: 'Recorded Quantity', ur: 'درج مقدار' },
  difference: { en: 'Difference', ur: 'فرق' },
  newReceipt: { en: 'New Receipt', ur: 'نئی رسید' },
  newIssue: { en: 'New Issue', ur: 'نیا اجرا' },
  newNote: { en: 'New Note', ur: 'نیا نوٹ' },
  editItem: { en: 'Edit Item', ur: 'آئٹم میں ترمیم' },
  addItem: { en: 'Add Item', ur: 'آئٹم شامل کریں' },
  itemDetails: { en: 'Item Details', ur: 'آئٹم کی تفصیل' },
  receive: { en: 'Receive', ur: 'وصول' },
  issue: { en: 'Issue', ur: 'اجرا' },
  wastage: { en: 'Wastage', ur: 'بربادی' },
  verify: { en: 'Verify Stock', ur: 'اسٹاک جانچیں' },
  transfer: { en: 'Transfer', ur: 'منتقلی' },
  shoppingList: { en: 'Shopping List', ur: 'خریداری کی فہرست' },
  mealHistory: { en: 'Meal History', ur: 'کھانوں کی ہسٹری' },
  menuBuilder: { en: 'Menu Builder', ur: 'مینیو بنانے والا' },
  mealPlanner: { en: 'Meal Planner', ur: 'کھانا پلانر' },
  prepareMeal: { en: 'Prepare Meal', ur: 'کھانا تیار کریں' },
  weeklyMenu: { en: 'Weekly Menu', ur: 'ہفتہ وار مینیو' },
  newDish: { en: 'New Dish', ur: 'نیا ڈش' },
  ingredients: { en: 'Ingredients', ur: 'اجزا' },
  servings: { en: 'Servings', ur: 'افراد' },
  expectedPeople: { en: 'Expected People', ur: 'متوقع افراد' },
  cookName: { en: "Cook's Name", ur: 'باورچی کا نام' },
  createBackup: { en: 'Create Backup', ur: 'بیک اپ بنائیں' },
  restoreBackup: { en: 'Restore Backup', ur: 'بیک اپ بحال کریں' },
  lastBackup: { en: 'Last backup', ur: 'آخری بیک اپ' },
  exportCsv: { en: 'Export CSV', ur: 'سی ایس وی' },
  monthlySummary: { en: 'Monthly Summary', ur: 'ماہانہ خلاصہ' },
  donation: { en: 'Donation', ur: 'عطیہ' },
  market: { en: 'Market Delivery', ur: 'بازار سے ترسیل' },
  returned: { en: 'Returned Ration', ur: 'واپس آیا راشن' },
  stockTransfer: { en: 'Stock Transfer', ur: 'اسٹاک منتقلی' },
  other: { en: 'Other', ur: 'دیگر' },
  generalUsage: { en: 'General Kitchen Usage', ur: 'کچن عام استعمال' },
  guests: { en: 'Guest Refreshments', ur: 'مہمانوں کے لیے' },
  events: { en: 'Special Events', ur: 'خاص تقریبات' },
  extraMeal: { en: 'Additional Meal', ur: 'اضافی کھانا' },
  staff: { en: 'Staff Requirements', ur: 'عملے کی ضرورت' },
  donationOut: { en: 'Donation Distribution', ur: 'عطیے کی تقسیم' },
  damaged: { en: 'Damaged Stock', ur: 'خراب اسٹاک' },
  expired: { en: 'Expired Stock', ur: 'میعاد ختم' },
};

interface LangCtx {
  lang: Lang;
  setLang: (l: Lang) => Promise<void>;
  t: (key: string) => string;
  isUrdu: boolean;
}

const Ctx = createContext<LangCtx>({ lang: 'en', setLang: async () => {}, t: k => k, isUrdu: false });
export const useLang = () => useContext(Ctx);

export function LangProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');

  useEffect(() => {
    (async () => {
      const saved = (await settingGet('language').catch(() => '')) as Lang;
      if (saved === 'ur' || saved === 'en') setLangState(saved);
    })();
  }, []);

  // Keep RTL in sync with language (reload once if it mismatches).
  useEffect(() => {
    const wantRtl = lang === 'ur';
    if (I18nManager.isRTL !== wantRtl) {
      try {
        I18nManager.allowRTL(true);
        I18nManager.forceRTL(wantRtl);
        DevSettings.reload();
      } catch {}
    }
  }, [lang]);

  const setLang = useCallback(async (l: Lang) => {
    setLangState(l);
    await settingSet('language', l).catch(() => {});
  }, []);

  const t = useCallback((key: string) => DICT[key]?.[lang] ?? DICT[key]?.en ?? key, [lang]);

  return <Ctx.Provider value={{ lang, setLang, t, isUrdu: lang === 'ur' }}>{children}</Ctx.Provider>;
}
