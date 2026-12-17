import { format } from "date-fns";

export function money(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  return `Rs. ${v.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: v % 1 ? 2 : 0 })}`;
}

export function num(n: number | null | undefined, digits = 2): string {
  const v = Number(n ?? 0);
  return v.toLocaleString("en-US", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
}

export function fmtDate(d?: string | null): string {
  if (!d) return "—";
  try {
    return format(new Date(d.length === 10 ? d + "T00:00:00" : d), "d MMM yyyy");
  } catch {
    return d;
  }
}

export function fmtDateTime(d?: string | null): string {
  if (!d) return "—";
  try {
    return format(new Date(d), "d MMM yyyy, h:mm a");
  } catch {
    return d;
  }
}

export function today(): string {
  return format(new Date(), "yyyy-MM-dd");
}

export function currentMonth(): string {
  return format(new Date(), "yyyy-MM");
}

export function titleCase(s?: string | null): string {
  if (!s) return "—";
  return s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
