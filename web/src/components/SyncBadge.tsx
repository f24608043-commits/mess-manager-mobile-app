"use client";

import { useSyncExternalStore } from "react";
import { CloudOff, RefreshCw, CheckCircle2, AlertTriangle, Cloud } from "lucide-react";
import { getSyncSnapshot, subscribeSync, syncNow } from "@/lib/sync";

const SERVER_SNAP = { status: "online" as const, pending: 0 };

const labels: Record<string, { text: string; cls: string; icon: typeof Cloud }> = {
  online: { text: "Synced", cls: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 },
  synced: { text: "Synced", cls: "bg-emerald-100 text-emerald-800", icon: CheckCircle2 },
  pending: { text: "Pending Sync", cls: "bg-amber-100 text-amber-800", icon: RefreshCw },
  syncing: { text: "Syncing…", cls: "bg-sky-100 text-sky-800", icon: RefreshCw },
  offline: { text: "Offline", cls: "bg-slate-200 text-slate-600", icon: CloudOff },
  failed: { text: "Sync Failed", cls: "bg-red-100 text-red-700", icon: AlertTriangle },
};

export function SyncBadge() {
  const snap = useSyncExternalStore(subscribeSync, getSyncSnapshot, () => SERVER_SNAP);
  const meta = labels[snap.status] ?? labels.synced;
  const Icon = meta.icon;
  const text =
    snap.status === "pending" && snap.pending > 0
      ? `Pending Sync (${snap.pending})`
      : snap.status === "offline"
        ? "Offline"
        : meta.text;
  return (
    <div className="flex items-center gap-2">
      <button
        onClick={() => void syncNow()}
        title="Sync now"
        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${meta.cls} hover:opacity-80 transition-opacity`}
      >
        <Icon size={13} className={snap.status === "syncing" ? "animate-spin" : ""} />
        {text}
        <RefreshCw size={11} className="opacity-50" />
      </button>
    </div>
  );
}

export function OfflineBanner() {
  const snap = useSyncExternalStore(subscribeSync, getSyncSnapshot, () => SERVER_SNAP);
  if (snap.status !== "offline") return null;
  return (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-800 text-sm font-medium px-4 py-2 flex items-center gap-2">
      <CloudOff size={15} />
      You are offline — changes are saved locally and will sync when the
      connection returns.
    </div>
  );
}
