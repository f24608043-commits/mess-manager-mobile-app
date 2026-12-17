// Mess Manager — design tokens & helpers
export const colors = {
  primary: '#087A40',
  primaryDark: '#04552D',
  primaryLight: '#E7F4EC',
  bg: '#F6F7F4',
  card: '#FFFFFF',
  text: '#1B2B21',
  muted: '#6B7B72',
  border: '#E3E8E4',
  orange: '#E8890C',
  orangeBg: '#FDF1DE',
  red: '#D64545',
  redBg: '#FBE9E9',
  blue: '#2B6CB0',
  blueBg: '#E8F0F9',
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
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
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
