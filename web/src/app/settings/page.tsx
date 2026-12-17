"use client";

import { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { api, getStoredOrg, isOnline, setSession, getToken, getStoredUser } from "@/lib/api";
import { Button, Card, CardHeader, Field, Input } from "@/components/ui";
import type { Org } from "@/lib/types";
import { useSession } from "@/lib/session";

export default function SettingsPage() {
  const { org, user } = useSession();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("PKR");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const stored = getStoredOrg<Org>();
      if (stored) { setName(stored.name ?? ""); setCurrency(stored.currency ?? "PKR"); }
      if (isOnline() && getToken()) {
        try {
          const s = await api<{ org?: Org } & Org>("/api/settings");
          const o = (s.org ?? s) as Org;
          setName(o.name ?? ""); setCurrency(o.currency ?? "PKR");
        } catch { /* keep stored */ }
      }
      setLoading(false);
    })();
  }, []);

  async function save() {
    setSaving(true); setMsg(null);
    try {
      if (isOnline()) {
        await api("/api/settings", { method: "PUT", body: { name, currency } });
      }
      const cur = getStoredOrg<Org>();
      if (cur) setSession(getToken()!, getStoredUser(), { ...cur, name, currency });
      setMsg("Settings saved.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed to save");
    } finally { setSaving(false); }
  }

  if (user?.role !== "admin") {
    return <p className="text-emerald-900/60">Only administrators can change settings.</p>;
  }

  return (
    <div className="space-y-5 max-w-xl">
      <div>
        <h1 className="text-2xl font-bold text-emerald-950">Settings</h1>
        <p className="text-sm text-emerald-900/50">Organisation preferences</p>
      </div>
      {loading ? <p className="text-emerald-900/50">Loading…</p> : (
        <Card className="p-6">
          <CardHeader title="Organisation" />
          <div className="px-5 pb-5 space-y-4">
            <Field label="Organisation Name">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Currency">
              <Input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={5} />
            </Field>
            <div className="flex items-center gap-3">
              <Button onClick={save} disabled={saving}><Save size={16} /> {saving ? "Saving…" : "Save Settings"}</Button>
              {msg && <span className="text-sm text-emerald-700 font-medium">{msg}</span>}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
