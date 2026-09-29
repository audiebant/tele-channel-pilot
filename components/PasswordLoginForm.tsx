"use client";

// Username/password login form (parallel entry to the Telegram widget). On
// success it does a FULL navigation — window.location.assign, not
// router.push — so the server components observe the freshly set cookie.

import { useState } from "react";
import { useTranslations } from "next-intl";

export function PasswordLoginForm() {
  const t = useTranslations("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/auth/password-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        // Full navigation on purpose (not router.push): the Router Cache may
        // replay the pre-login prefetched RSC payload for /posts.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/posts");
        return;
      }
      if (res.status === 429) {
        setMsg(t("errors.rateLimited", { sec: data.retryAfterSec ?? 60 }));
      } else if (res.status === 401) {
        setMsg(t("errors.invalidCredentials"));
      } else {
        setMsg(data.error ?? t("errors.network"));
      }
    } catch {
      setMsg(t("errors.network"));
    } finally {
      setBusy(false);
    }
  }

  const input =
    "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

  return (
    <form onSubmit={submit} className="mt-6 space-y-3">
      <h2 className="text-center text-sm font-medium text-neutral-700">{t("passwordTitle")}</h2>
      <label className="block text-xs text-neutral-500">
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder={t("usernamePlaceholder")}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          minLength={3}
          maxLength={64}
          className={input}
        />
      </label>
      <label className="block text-xs text-neutral-500">
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t("passwordPlaceholder")}
          autoComplete="current-password"
          required
          minLength={8}
          maxLength={128}
          className={input}
        />
      </label>
      <button
        type="submit"
        disabled={busy || username.trim().length < 3 || password.length < 8}
        className="w-full rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
      >
        {busy ? t("signingIn") : t("signIn")}
      </button>
      {msg && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</p>}
    </form>
  );
}
