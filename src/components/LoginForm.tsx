"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });

      if (response.ok) {
        router.replace(next);
        router.refresh();
        return;
      }

      const body = await response.json().catch(() => ({}));
      setError(typeof body.error === "string" ? body.error : "Sign-in failed.");
    } catch {
      setError("Could not reach the server. Check that it is still running.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-4">
      <label className="flex flex-col gap-1.5">
        <span className="eyebrow">Username</span>
        <input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          required
          className="border border-rule-strong bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
        />
      </label>

      <label className="flex flex-col gap-1.5">
        <span className="eyebrow">Password</span>
        <input
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          required
          className="border border-rule-strong bg-surface px-3 py-2 text-sm outline-none focus:border-ink"
        />
      </label>

      {error && (
        <p role="alert" className="border-l-2 border-quarantine pl-3 text-sm text-quarantine">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="mt-1 bg-ink px-4 py-2.5 text-sm font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
