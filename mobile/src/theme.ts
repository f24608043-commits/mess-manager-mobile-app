// Mess Stock Manager — Islamic theme design tokens
export const colors = {
  primary: '#0D5C3E', // Islamic Green
  primaryDark: '#073D28',
  primaryLight: '#E8F5E9',
  bg: '#FAFAF5', // Warm cream background
  card: '#FFFFFF',
  text: '#1A2E1A',
  muted: '#5A6B5A',
  border: '#D4E0D4',
  gold: '#C9A227', // Gold accent
  goldBg: '#FDF8E8',
  orange: '#D4880F',
  orangeBg: '#FDF0D9',
  red: '#B91C1C',
  redBg: '#FEE2E2',
  blue: '#1E40AF', // Deep blue
  blueBg: '#DBEAFE',
  white: '#FFFFFF',
};

export const money = (n: any): string => {
  const v = Number(n ?? 0);
  return `Rs. ${v.toLocaleString('en-PK', { maximumFractionDigits: 2, minimumFractionDigits: v % 1 ? 2 : 0 })}`;
};

export const num = (n: any): number => {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
};

export const qty = (n: any): string => {
  const v = num(n);
  return v % 1 === 0 ? String(v) : v.toFixed(2).replace(/\.?0+$/, '');
};

export const today = (): string => new Date().toISOString().slice(0, 10);
export const monthKey = (d = new Date()): string => d.toISOString().slice(0, 7);
export const addDays = (iso: string, days: number): string => {
  const d = new Date(iso + 'T00:00:00');
  const result = new Date(d);
  result.setDate(result.getDate() + days);
  const year = result.getFullYear();
  const month = String(result.getMonth() + 1).padStart(2, '0');
  const day = String(result.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
export const fmtDate = (d?: string | null): string => {
  if (!d) return '—';
  const dt = new Date(d.length === 10 ? d + 'T00:00:00' : d);
  if (isNaN(dt.getTime())) return String(d);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const fmtDateTime = (d?: string | null): string => {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return String(d);
  return dt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
export const greeting = (): string => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};
export const todayLabel = (): string =>
  new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
