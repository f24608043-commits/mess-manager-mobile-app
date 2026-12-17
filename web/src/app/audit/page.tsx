"use client";

import { useEffect, useState } from "react";
import { api, isOnline } from "@/lib/api";
import { fmtDateTime, titleCase } from "@/lib/format";
import { Badge, Card, EmptyState, Table } from "@/components/ui";
import { useSession } from "@/lib/session";

interface Log {
  id: string; action: string; entity: string; entity_id?: string;
  payload?: Record<string, unknown> | null; created_at?: string; user_name?: string;
}

export default function AuditPage() {
  const { user } = useSession();
  const [rows, setRows] = useState<Log[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOnline()) { setError("Audit log requires an internet connection."); setRows([]); return; }
    api<Log[]>("/api/audit-logs?limit=200")
      .then(setRows)
      .catch((e) => { setError(e instanceof Error ? e.message : "Failed to load"); setRows([]); });
  }, []);

  if (user?.role !== "admin" && user?.role !== "auditor") {
    return <EmptyState title="Restricted" hint="Only admins and auditors can view the audit log." />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-emerald-950">Audit Log</h1>
        <p className="text-sm text-emerald-900/50">Recent system activity</p>
      </div>
      {error && <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">{error}</p>}
      <Card>
        {!rows?.length ? (
          <EmptyState title={error ? "Unavailable offline" : "No audit entries"} />
        ) : (
          <Table head={["Time", "User", "Action", "Entity", "Details"]}>
            {rows.map((l) => (
              <tr key={l.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3 whitespace-nowrap text-xs">{fmtDateTime(l.created_at)}</td>
                <td className="px-4 py-3">{l.user_name ?? "—"}</td>
                <td className="px-4 py-3"><Badge color="blue">{titleCase(l.action)}</Badge></td>
                <td className="px-4 py-3">{titleCase(l.entity)}{l.entity_id ? <span className="text-xs text-emerald-900/40 ml-1">{l.entity_id.slice(0, 8)}…</span> : null}</td>
                <td className="px-4 py-3 text-xs text-emerald-900/50 max-w-xs truncate">{l.payload ? JSON.stringify(l.payload) : "—"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
