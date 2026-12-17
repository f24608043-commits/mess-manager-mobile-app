"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard, Package, ShoppingCart, UtensilsCrossed, Menu as MenuIcon,
  X, LogOut, Boxes, AlertTriangle, ArrowLeftRight, ClipboardList,
  Wallet, Target, Truck, BarChart3, Users, Bell, ScrollText, Settings,
  PackagePlus, ChefHat, PackageMinus, MoreHorizontal,
} from "lucide-react";
import { useSession } from "@/lib/session";
import { SyncBadge, OfflineBanner } from "@/components/SyncBadge";
import { db } from "@/lib/db";
import { useLiveQuery } from "dexie-react-hooks";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/stock", label: "Stock", icon: Package },
  { href: "/purchases", label: "Purchases", icon: ShoppingCart },
  { href: "/meals", label: "Meals", icon: UtensilsCrossed },
  { href: "/more", label: "More", icon: MoreHorizontal },
];

const MORE_LINKS = [
  { href: "/issues", label: "Stock Issues", icon: PackageMinus },
  { href: "/wastage", label: "Wastage", icon: AlertTriangle },
  { href: "/verification", label: "Stock Verification", icon: ClipboardList },
  { href: "/transfers", label: "Transfers", icon: ArrowLeftRight },
  { href: "/shopping-list", label: "Shopping List", icon: PackagePlus },
  { href: "/expenses", label: "Expenses", icon: Wallet },
  { href: "/budgets", label: "Budgets", icon: Target },
  { href: "/suppliers", label: "Suppliers", icon: Truck },
  { href: "/reports", label: "Reports", icon: BarChart3 },
];

const ADMIN_LINKS = [
  { href: "/users", label: "Users", icon: Users },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/audit", label: "Audit Log", icon: ScrollText },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, org, ready, logout } = useSession();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isLogin = pathname === "/login";

  const unread = useLiveQuery(
    () => db.notifications.filter((n) => !n.read).count(),
    []
  );

  useEffect(() => setMobileOpen(false), [pathname]);

  if (isLogin || !ready) {
    return <>{children}</>;
  }

  const isAdmin = user?.role === "admin";

  const navItem = (l: { href: string; label: string; icon: typeof Boxes }) => {
    const active =
      l.href === "/" ? pathname === "/" : pathname.startsWith(l.href);
    const Icon = l.icon;
    return (
      <Link
        key={l.href}
        href={l.href}
        className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
          active
            ? "bg-emerald-700 text-white shadow-sm"
            : "text-emerald-900/70 hover:bg-emerald-50 hover:text-emerald-900"
        }`}
      >
        <Icon size={18} />
        {l.label}
      </Link>
    );
  };

  const sidebar = (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-emerald-950/5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center">
            <UtensilsCrossed size={18} />
          </div>
          <div>
            <div className="font-bold text-emerald-950 leading-tight">
              Mess Manager
            </div>
            <div className="text-xs text-emerald-900/50">{org?.name ?? "Hostel Mess"}</div>
          </div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {NAV.map(navItem)}
        <div className="pt-4 pb-1 px-3.5 text-[11px] font-bold uppercase tracking-wider text-emerald-900/40">
          More
        </div>
        {MORE_LINKS.map(navItem)}
        {(isAdmin || user?.role === "auditor") && (
          <>
            <div className="pt-4 pb-1 px-3.5 text-[11px] font-bold uppercase tracking-wider text-emerald-900/40">
              Admin
            </div>
            {ADMIN_LINKS.filter((l) => isAdmin || l.href !== "/users").map(navItem)}
          </>
        )}
      </nav>
      <div className="p-3 border-t border-emerald-950/5">
        <div className="flex items-center gap-3 px-2 py-1">
          <div className="w-9 h-9 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-sm">
            {(user?.display_name ?? "?").slice(0, 1).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-emerald-950 truncate">
              {user?.display_name}
            </div>
            <div className="text-xs text-emerald-900/50 capitalize">
              {user?.role}
            </div>
          </div>
          <button
            onClick={logout}
            title="Sign out"
            className="p-2 rounded-lg text-emerald-900/50 hover:bg-red-50 hover:text-red-600"
          >
            <LogOut size={17} />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-white border-r border-emerald-950/5 sticky top-0 h-screen">
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-emerald-950/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-64 bg-white shadow-xl">
            {sidebar}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <OfflineBanner />
        <header className="sticky top-0 z-30 bg-[#f7f9f6]/90 backdrop-blur border-b border-emerald-950/5 px-4 lg:px-8 py-3 flex items-center gap-3">
          <button
            className="lg:hidden p-2 rounded-lg hover:bg-emerald-50 text-emerald-900"
            onClick={() => setMobileOpen(true)}
          >
            {mobileOpen ? <X size={20} /> : <MenuIcon size={20} />}
          </button>
          <div className="flex-1" />
          <Link
            href="/notifications"
            className="relative p-2 rounded-lg hover:bg-emerald-50 text-emerald-900"
          >
            <Bell size={19} />
            {(unread ?? 0) > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-4 h-4 flex items-center justify-center px-1">
                {unread}
              </span>
            )}
          </Link>
          <SyncBadge />
        </header>
        <main className="flex-1 px-4 lg:px-8 py-6 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
