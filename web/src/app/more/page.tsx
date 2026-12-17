"use client";

import Link from "next/link";
import {
  PackageMinus, AlertTriangle, ClipboardList, ArrowLeftRight, PackagePlus,
  Wallet, Target, Truck, BarChart3, Users, Bell, ScrollText, Settings, ChevronRight,
} from "lucide-react";
import { Card } from "@/components/ui";
import { useSession } from "@/lib/session";

const SECTIONS: { title: string; links: { href: string; label: string; desc: string; icon: typeof Wallet }[] }[] = [
  {
    title: "Operations",
    links: [
      { href: "/issues", label: "Stock Issues", desc: "Issue stock to kitchen / recipients", icon: PackageMinus },
      { href: "/wastage", label: "Wastage", desc: "Record spoiled / wasted stock", icon: AlertTriangle },
      { href: "/verification", label: "Stock Verification", desc: "Physical count & adjustments", icon: ClipboardList },
      { href: "/transfers", label: "Transfers", desc: "Move stock between warehouses", icon: ArrowLeftRight },
      { href: "/shopping-list", label: "Shopping List", desc: "Suggested purchases from low stock", icon: PackagePlus },
    ],
  },
  {
    title: "Finance",
    links: [
      { href: "/expenses", label: "Expenses", desc: "Mess running expenses", icon: Wallet },
      { href: "/budgets", label: "Budgets", desc: "Monthly spending budgets", icon: Target },
      { href: "/suppliers", label: "Suppliers", desc: "Supplier directory & balances", icon: Truck },
    ],
  },
  {
    title: "Insights & Admin",
    links: [
      { href: "/reports", label: "Reports", desc: "Registers, analytics & exports", icon: BarChart3 },
      { href: "/users", label: "Users", desc: "Manage mess staff accounts", icon: Users },
      { href: "/notifications", label: "Notifications", desc: "Low stock & system alerts", icon: Bell },
      { href: "/audit", label: "Audit Log", desc: "Activity history", icon: ScrollText },
      { href: "/settings", label: "Settings", desc: "Organisation & currency", icon: Settings },
    ],
  },
];

export default function MorePage() {
  const { user } = useSession();
  const isAdmin = user?.role === "admin";
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-emerald-950">More</h1>
        <p className="text-sm text-emerald-900/50">Operations, finance, reports and settings</p>
      </div>
      {SECTIONS.map((sec) => (
        <div key={sec.title}>
          <h2 className="text-xs font-bold uppercase tracking-wider text-emerald-900/40 mb-3">{sec.title}</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {sec.links
              .filter((l) => isAdmin || !["/users", "/audit", "/settings"].includes(l.href) || user?.role === "auditor" && l.href === "/audit")
              .map((l) => (
                <Link key={l.href} href={l.href}>
                  <Card className="p-4 flex items-center gap-4 hover:shadow-md transition-shadow h-full">
                    <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700"><l.icon size={20} /></div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-emerald-950 text-sm">{l.label}</div>
                      <div className="text-xs text-emerald-900/50 truncate">{l.desc}</div>
                    </div>
                    <ChevronRight size={16} className="text-emerald-900/30" />
                  </Card>
                </Link>
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}
