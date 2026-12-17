"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { db } from "@/lib/db";
import { api, isOnline } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { Badge, Button, Card, EmptyState } from "@/components/ui";
import { useSession } from "@/lib/session";

export default function NotificationsPage() {
  const { user } = useSession();
  const [busy, setBusy] = useState(false);
  const notifs = useLiveQuery(
    () => db.notifications.orderBy("created_at").reverse().toArray(),
    []
  );

  async function markRead(id: string) {
    await db.notifications.update(id, { read: true });
    if (isOnline()) {
      try { await api(`/api/notifications/${id}/read`, { method: "POST" }); } catch { /* ignore */ }
    }
  }

  async function markAll() {
    const unread = (notifs ?? []).filter((n) => !n.read);
    for (const n of unread) await db.notifications.update(n.id, { read: true });
    if (isOnline()) {
      for (const n of unread) {
        try { await api(`/api/notifications/${n.id}/read`, { method: "POST" }); } catch { /* ignore */ }
      }
    }
  }

  async function generate() {
    setBusy(true);
    try {
      if (isOnline()) await api("/api/notifications/generate", { method: "POST" });
    } catch { /* ignore */ } finally { setBusy(false); }
  }

  const unread = (notifs ?? []).filter((n) => !n.read).length;

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-emerald-950">Notifications</h1>
          <p className="text-sm text-emerald-900/50">{unread} unread</p>
        </div>
        <div className="flex gap-2">
          {unread > 0 && <Button variant="secondary" onClick={markAll}><CheckCheck size={16} /> Mark all read</Button>}
          {user?.role === "admin" && (
            <Button variant="secondary" onClick={generate} disabled={busy || !isOnline()}>
              <RefreshCw size={16} /> {busy ? "Generating…" : "Generate alerts"}
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        {!notifs?.length ? (
          <Card><EmptyState title="No notifications" hint="Low-stock and system alerts will appear here." /></Card>
        ) : (
          notifs.map((n) => (
            <Card key={n.id} className={`p-4 flex gap-4 ${n.read ? "opacity-70" : ""}`}>
              <div className={`p-2.5 rounded-xl h-fit ${n.read ? "bg-slate-100 text-slate-400" : "bg-amber-50 text-amber-600"}`}>
                <Bell size={18} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-950 text-sm">{n.title}</span>
                  {!n.read && <Badge color="amber">New</Badge>}
                </div>
                {n.body && <p className="text-sm text-emerald-900/60 mt-0.5">{n.body}</p>}
                <p className="text-xs text-emerald-900/40 mt-1">{fmtDateTime(n.created_at)}</p>
              </div>
              {!n.read && (
                <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => markRead(n.id)}>Mark read</Button>
              )}
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
