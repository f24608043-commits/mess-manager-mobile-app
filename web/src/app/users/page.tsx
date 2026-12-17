"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { api } from "@/lib/api";
import { db } from "@/lib/db";
import { fmtDateTime, titleCase } from "@/lib/format";
import { Badge, Button, Card, CardHeader, EmptyState, Table } from "@/components/ui";
import { useSession } from "@/lib/session";

export default function UsersPage() {
  const { user: me } = useSession();
  const [busy, setBusy] = useState<string | null>(null);
  const users = useLiveQuery(() => dbUsers(), []);

  async function toggle(u: { id: string; is_active: boolean }) {
    setBusy(u.id);
    try {
      await api(`/api/users/${u.id}`, { method: "PATCH", body: { is_active: !u.is_active } });
      await db.users.update(u.id, { is_active: !u.is_active });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed");
    } finally { setBusy(null); }
  }

  if (me?.role !== "admin") {
    return <EmptyState title="Admins only" hint="Only administrators can manage users." />;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-emerald-950">Users</h1>
        <p className="text-sm text-emerald-900/50">Mess staff accounts</p>
      </div>
      <Card>
        {!users?.length ? (
          <EmptyState title="No users synced yet" hint="Users appear after the first data sync." />
        ) : (
          <Table head={["Name", "Username", "Role", "Status", ""]}>
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-emerald-50/40">
                <td className="px-4 py-3 font-medium">{u.display_name}</td>
                <td className="px-4 py-3">{u.username}</td>
                <td className="px-4 py-3"><Badge color={u.role === "admin" ? "green" : "gray"}>{titleCase(u.role)}</Badge></td>
                <td className="px-4 py-3"><Badge color={u.is_active ? "green" : "red"}>{u.is_active ? "Active" : "Disabled"}</Badge></td>
                <td className="px-4 py-3 text-right">
                  <Button variant="secondary" className="!px-3 !py-1.5 text-xs" disabled={busy === u.id} onClick={() => toggle(u)}>
                    {u.is_active ? "Disable" : "Enable"}
                  </Button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
function dbUsers() {
  return db.users.toArray();
}
