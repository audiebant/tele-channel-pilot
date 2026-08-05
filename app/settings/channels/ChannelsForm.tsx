"use client";

import { useState } from "react";

const STEPS = [
  { n: 1, t: "创建/获取 Bot", d: "在 @BotFather 创建或查看 Bot，拿到 Token。" },
  { n: 2, t: "获取 Chat ID", d: "把 Bot 加入目标频道，用 @username_to_id 等工具取频道 Chat ID（形如 -100…）。" },
  { n: 3, t: "设为管理员", d: "在频道设置里把 Bot 设为管理员并授予发布消息权限。" },
  { n: 4, t: "填写并校验", d: "填入标签、Token、Chat ID，点击「绑定并校验」。" },
];

export function ChannelsForm({ botUsername }: { botUsername: string }) {
  const [label, setLabel] = useState("");
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, token, chatId }),
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ ok: true, text: `已绑定：${data.channelTitle ?? label}（${data.chatType}，${data.memberCount ?? "?"} 成员）` });
        setLabel("");
        setToken("");
        setChatId("");
        // refresh the server-rendered list
        setTimeout(() => window.location.reload(), 800);
      } else {
        setMsg({ ok: false, text: data.error ?? "绑定失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6">
      <details className="text-sm text-neutral-600">
        <summary className="cursor-pointer font-semibold text-neutral-700">首次配置引导</summary>
        <ol className="mt-3 space-y-2">
          {STEPS.map((s) => (
            <li key={s.n} className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs text-white">
                {s.n}
              </span>
              <span>
                <b>{s.t}</b> — {s.d}
              </span>
            </li>
          ))}
        </ol>
        {botUsername && <p className="mt-3 text-xs text-neutral-400">登录用 Bot：@{botUsername}</p>}
      </details>

      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-xs text-neutral-500">
            标签
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="主频道"
              className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            />
          </label>
          <label className="text-xs text-neutral-500">
            Bot Token
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="123456:ABC-DEF..."
              className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            />
          </label>
          <label className="text-xs text-neutral-500">
            Chat ID
            <input
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              placeholder="-1001234567890"
              className="mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy || !label || !token || !chatId}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "校验中…" : "绑定并校验"}
        </button>
      </form>

      {msg && (
        <div
          className={`rounded-lg p-3 text-sm ${
            msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
          }`}
        >
          {msg.text}
        </div>
      )}
    </section>
  );
}
