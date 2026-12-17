"use client";

import { type ReactNode, type ButtonHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { X } from "lucide-react";

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`bg-white rounded-2xl shadow-sm border border-emerald-950/5 ${className}`}>
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  subtitle,
  action,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
      <div>
        <h3 className="font-semibold text-emerald-950 text-base">{title}</h3>
        {subtitle && <p className="text-sm text-emerald-900/50 mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

type BtnVariant = "primary" | "secondary" | "danger" | "ghost" | "success";

const btnStyles: Record<BtnVariant, string> = {
  primary:
    "bg-emerald-700 hover:bg-emerald-800 text-white shadow-sm disabled:bg-emerald-300",
  secondary:
    "bg-white border border-emerald-900/15 text-emerald-900 hover:bg-emerald-50 disabled:opacity-50",
  danger: "bg-red-600 hover:bg-red-700 text-white disabled:bg-red-300",
  ghost: "text-emerald-800 hover:bg-emerald-50 disabled:opacity-50",
  success: "bg-emerald-600 hover:bg-emerald-700 text-white disabled:bg-emerald-300",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${btnStyles[variant]} ${className}`}
    />
  );
}

export function Badge({
  children,
  color = "gray",
  className = "",
}: {
  children: ReactNode;
  color?: "green" | "red" | "orange" | "gray" | "blue" | "amber";
  className?: string;
}) {
  const styles: Record<string, string> = {
    green: "bg-emerald-100 text-emerald-800",
    red: "bg-red-100 text-red-700",
    orange: "bg-orange-100 text-orange-700",
    amber: "bg-amber-100 text-amber-800",
    blue: "bg-sky-100 text-sky-800",
    gray: "bg-slate-100 text-slate-600",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${styles[color]} ${className}`}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-emerald-950/40 p-4"
      onClick={onClose}
    >
      <div
        className={`bg-white rounded-2xl shadow-xl w-full ${wide ? "max-w-3xl" : "max-w-lg"} max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-emerald-950/5 sticky top-0 bg-white rounded-t-2xl">
          <h2 className="font-semibold text-emerald-950 text-lg">{title}</h2>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-900/60"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="block text-sm font-medium text-emerald-950/80 mb-1">
        {label}
      </span>
      {children}
      {hint && <span className="block text-xs text-emerald-900/50 mt-1">{hint}</span>}
    </label>
  );
}

const inputCls =
  "w-full rounded-xl border border-emerald-900/15 bg-white px-3.5 py-2.5 text-sm text-emerald-950 placeholder:text-emerald-900/35 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 focus:border-emerald-600";

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}
export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}
export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputCls} ${props.className ?? ""}`} />;
}

export function StatCard({
  label,
  value,
  icon,
  tone = "green",
}: {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  tone?: "green" | "red" | "orange" | "blue" | "amber";
}) {
  const tones = {
    green: "bg-emerald-50 text-emerald-700",
    red: "bg-red-50 text-red-600",
    orange: "bg-orange-50 text-orange-600",
    blue: "bg-sky-50 text-sky-600",
    amber: "bg-amber-50 text-amber-600",
  };
  return (
    <Card className="p-4 flex items-center gap-4">
      {icon && (
        <div className={`p-3 rounded-xl ${tones[tone]}`}>{icon}</div>
      )}
      <div className="min-w-0">
        <div className="text-xs font-medium text-emerald-900/55 uppercase tracking-wide">
          {label}
        </div>
        <div className="text-xl font-bold text-emerald-950 truncate">{value}</div>
      </div>
    </Card>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="text-center py-12 px-6">
      <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 mb-3">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" />
          <path d="M3 8l9 5 9-5M12 13v8" />
        </svg>
      </div>
      <p className="font-semibold text-emerald-950">{title}</p>
      {hint && <p className="text-sm text-emerald-900/50 mt-1 max-w-sm mx-auto">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent ${className}`}
    />
  );
}

export function Table({
  head,
  children,
}: {
  head: ReactNode[];
  children: ReactNode;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-emerald-900/50 border-b border-emerald-950/5">
            {head.map((h, i) => (
              <th key={i} className="px-4 py-2.5 font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-emerald-950/5">{children}</tbody>
      </table>
    </div>
  );
}

export function StockBadge({ qty, minStock }: { qty: number; minStock?: number }) {
  const out = qty <= 0;
  const low = !out && minStock != null && qty <= minStock;
  if (out) return <Badge color="red">Out of stock</Badge>;
  if (low) return <Badge color="orange">Low stock</Badge>;
  return <Badge color="green">In stock</Badge>;
}
