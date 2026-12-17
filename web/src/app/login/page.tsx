"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UtensilsCrossed, LogIn, AlertCircle } from "lucide-react";
import { login, setSession, ApiError } from "@/lib/api";
import { Button, Input, Field } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await login(username.trim(), password);
      setSession(res.token, res.user, res.org);
      router.replace("/dashboard");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.status === 401
            ? "Invalid username or password"
            : `Login failed: ${err.message}`
          : "Cannot reach server. Check that the API is running."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-emerald-800 via-emerald-700 to-emerald-900 p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/15 text-white mb-4">
            <UtensilsCrossed size={30} />
          </div>
          <h1 className="text-3xl font-bold text-white">Mess Manager</h1>
          <p className="text-emerald-100/80 mt-1">
            Hostel mess food stock &amp; meal management
          </p>
        </div>
        <div className="bg-white rounded-2xl shadow-2xl p-8">
          <form onSubmit={submit} className="space-y-5">
            <Field label="Username">
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. admin"
                autoComplete="username"
                required
                autoFocus
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
            </Field>
            {error && (
              <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                {error}
              </div>
            )}
            <Button type="submit" className="w-full py-3 text-base" disabled={loading}>
              <LogIn size={18} />
              {loading ? "Signing in…" : "Sign In"}
            </Button>
          </form>
          <div className="mt-6 pt-5 border-t border-emerald-950/5 text-xs text-emerald-900/50 space-y-1">
            <p className="font-semibold text-emerald-900/70">Demo accounts</p>
            <p>admin / admin123 · storekeeper / store123</p>
            <p>cook / cook123 · accountant / acc123</p>
          </div>
        </div>
      </div>
    </div>
  );
}
