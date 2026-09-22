"use client";

import { useState } from "react";

export interface SourceRow {
  id: string;
  label: string;
  source: string;
  chatId: string | null;
  groupTitle: string | null;
  enabled: boolean;
  registeredAt: string | null;
  lastError: string | null;
}

const input =
  "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

export function SourcesManager({ sources }: { sources: SourceRow[] }) {
  const [label, setLabel] = useState("");
  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function call(
    step: string,
    path: string,
    init?: RequestInit,
    successText: string = "操作成功",
  ) {
    setBusy(step);
    setMsg(null);
    try {
      const res = await fetch(path, init);
      const data = await res.json();
      if (res.ok) {
        setMsg({ ok: true, text: successText });
        setTimeout(() => window.location.reload(), 800);
      } else {
        setMsg({ ok: false, text: data.error ?? "操作失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(null);
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    await call(
      "add",
      "/api/group-report/sources",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, botToken, chatId: chatId || undefined }),
      },
      "来源已创建，接下来点击「注册 webhook」",
    );
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-neutral-700">绑定采集 Bot</h2>
        <form onSubmit={add} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="text-xs text-neutral-500">
            标签
            <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="茶馆群" className={input} />
          </label>
          <label className="text-xs text-neutral-500">
            Bot Token
            <input
              type="password"
              value={botToken}
              onChange={(e) => setBotToken(e.target.value)}
              placeholder="123456:ABC-DEF..."
              className={input}
            />
          </label>
          <label className="text-xs text-neutral-500">
            Chat ID（可选，限定单个群）
            <input value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder="-1001234567890" className={input} />
          </label>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={busy !== null || !label || !botToken}
              className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              {busy === "add" ? "创建中…" : "创建来源"}
            </button>
          </div>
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

      <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
        {sources.length === 0 ? (
          <p className="p-8 text-center text-sm text-neutral-400">还没有采集来源</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-2 font-medium">标签</th>
                <th className="px-4 py-2 font-medium">限定群</th>
                <th className="px-4 py-2 font-medium">Webhook</th>
                <th className="px-4 py-2 font-medium">状态</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody>
              {sources.map((s) => (
                <tr key={s.id} className="border-t border-neutral-100 align-top">
                  <td className="px-4 py-3">
                    <p className="text-neutral-800">{s.label}</p>
                    {s.groupTitle && <p className="text-xs text-neutral-400">{s.groupTitle}</p>}
                    {s.lastError && <p className="text-xs text-red-400">{s.lastError}</p>}
                  </td>
                  <td className="px-4 py-3 text-neutral-600">{s.chatId ?? "（任意群）"}</td>
                  <td className="px-4 py-3 text-neutral-500">
                    {s.registeredAt ? s.registeredAt : <span className="text-amber-600">未注册</span>}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        s.enabled ? "bg-green-100 text-green-700" : "bg-neutral-100 text-neutral-500"
                      }`}
                    >
                      {s.enabled ? "启用" : "停用"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-3">
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          call(
                            `reg-${s.id}`,
                            `/api/group-report/sources/${s.id}/register-webhook`,
                            { method: "POST" },
                            "webhook 注册成功",
                          )
                        }
                        className="text-neutral-900 hover:underline disabled:opacity-30"
                      >
                        {busy === `reg-${s.id}` ? "注册中…" : "注册 webhook"}
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          call(
                            `tog-${s.id}`,
                            `/api/group-report/sources/${s.id}`,
                            {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ enabled: !s.enabled }),
                            },
                            s.enabled ? "已停用" : "已启用",
                          )
                        }
                        className="text-neutral-600 hover:underline disabled:opacity-30"
                      >
                        {s.enabled ? "停用" : "启用"}
                      </button>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() =>
                          call(
                            `del-${s.id}`,
                            `/api/group-report/sources/${s.id}`,
                            { method: "DELETE" },
                            "已删除",
                          )
                        }
                        className="text-red-500 hover:underline disabled:opacity-30"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
