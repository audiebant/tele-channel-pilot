"use client";

import { useState } from "react";
import type { BotVerified } from "@prisma/client";

export interface InitialConfig {
  chatId: string;
  channelTitle: string | null;
  chatType: string | null;
  memberCount: number | null;
  verifiedStatus: BotVerified;
  lastError: string | null;
}

const STEPS = [
  { n: 1, t: "创建 Bot", d: "在 @BotFather 执行 /newbot，获取 Bot Token。" },
  { n: 2, t: "获取 Chat ID", d: "将 Bot 加入目标频道，使用 @username_to_id 或类似工具获取频道 Chat ID（形如 -1001234567890）。" },
  { n: 3, t: "设为管理员", d: "在频道设置中将该 Bot 添加为管理员，并授予「发布消息」权限。" },
  { n: 4, t: "填写并校验", d: "在下方填入 Token 与 Chat ID，点击「绑定并校验」。" },
];

export function BotConfigForm({
  initial,
  botUsername,
}: {
  initial: InitialConfig | null;
  botUsername: string;
}) {
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState(initial?.chatId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initial?.verifiedStatus === "INVALID" ? initial.lastError : null);
  const [success, setSuccess] = useState<{ channelTitle: string | null; chatType: string; memberCount: number | null } | null>(
    initial?.verifiedStatus === "VALID"
      ? { channelTitle: initial.channelTitle, chatType: initial.chatType ?? "channel", memberCount: initial.memberCount }
      : null,
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/bot-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, chatId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "绑定失败");
      } else {
        setSuccess({
          channelTitle: data.channelTitle,
          chatType: data.chatType,
          memberCount: data.memberCount,
        });
        setToken("");
      }
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {!initial?.verifiedStatus || initial.verifiedStatus !== "VALID" ? (
        <section className="rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="mb-4 text-sm font-semibold text-neutral-700">首次配置引导</h2>
          <ol className="space-y-3">
            {STEPS.map((s) => (
              <li key={s.n} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-900 text-xs text-white">
                  {s.n}
                </span>
                <div>
                  <p className="text-sm font-medium text-neutral-900">{s.t}</p>
                  <p className="text-sm text-neutral-500">{s.d}</p>
                </div>
              </li>
            ))}
          </ol>
          {botUsername && (
            <p className="mt-4 text-xs text-neutral-400">当前 Bot 用户名：@{botUsername}</p>
          )}
        </section>
      ) : null}

      <form onSubmit={submit} className="rounded-2xl border border-neutral-200 bg-white p-6">
        <label className="block text-sm font-medium text-neutral-700">Bot Token</label>
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={initial ? "已绑定，输入新 Token 可重新绑定" : "123456:ABC-DEF..."}
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
          autoComplete="off"
        />
        <label className="mt-4 block text-sm font-medium text-neutral-700">频道 Chat ID</label>
        <input
          value={chatId}
          onChange={(e) => setChatId(e.target.value)}
          placeholder="-1001234567890"
          className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
        <button
          type="submit"
          disabled={busy || !token || !chatId}
          className="mt-5 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "校验中…" : "绑定并校验"}
        </button>
      </form>

      {success && (
        <div className="rounded-2xl border border-green-200 bg-green-50 p-6">
          <p className="text-sm font-semibold text-green-800">绑定成功</p>
          <dl className="mt-3 space-y-1 text-sm text-green-700">
            <div>频道名称：{success.channelTitle ?? "（无标题）"}</div>
            <div>类型：{success.chatType}</div>
            <div>成员数：{success.memberCount ?? "未知"}</div>
            <div>Chat ID：{chatId}</div>
          </dl>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-medium text-red-700">绑定失败</p>
          <p className="mt-1 text-sm text-red-600">{error}</p>
        </div>
      )}
    </div>
  );
}
