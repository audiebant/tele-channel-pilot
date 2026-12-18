"use client";

import { useState } from "react";
import Link from "next/link";

export interface SourceRow {
  id: string;
  label: string;
  source: string;
  chatId: string | null;
  groupTitle: string | null;
  enabled: boolean;
  autoEnabled: boolean;
  /** Off: the daily run stops at IMAGE_READY for a human; on: it submits to publishChannelId. */
  autoPublish: boolean;
  generateAt: string | null;
  publishChannelId: number | null;
  registeredAt: string | null;
  lastError: string | null;
  /** Pool health (lib/group-report/source-health): when the newest row landed, and how many are ordinary. */
  lastReceivedAt: string | null;
  poolTotal: number;
  poolWindow: number;
  poolOrdinary: number;
  /** Registered an hour, yet silent or hearing only what a hidden bot hears. */
  hint: "silent" | "privacy" | null;
}

const input =
  "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";

function AutoConfig({
  row,
  channels,
  tz,
}: {
  row: SourceRow;
  channels: { id: number; label: string }[];
  tz: string;
}) {
  const [autoEnabled, setAutoEnabled] = useState(row.autoEnabled);
  const [autoPublish, setAutoPublish] = useState(row.autoPublish);
  const [generateAt, setGenerateAt] = useState(row.generateAt ?? "08:45");
  const [channelId, setChannelId] = useState(row.publishChannelId ? String(row.publishChannelId) : "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/group-report/sources/${row.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          autoEnabled,
          autoPublish,
          generateAt: autoEnabled ? generateAt : null,
          publishChannelId: autoEnabled && autoPublish && channelId ? Number(channelId) : null,
        }),
      });
      const data = await res.json();
      setMsg(res.ok ? "已保存" : (data.error ?? "保存失败"));
      if (res.ok) setTimeout(() => window.location.reload(), 800);
    } catch {
      setMsg("网络错误");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-2 rounded-lg bg-neutral-50 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={autoEnabled}
            onChange={(e) => setAutoEnabled(e.target.checked)}
          />
          每日自动出报
        </label>
        <span>于</span>
        <input
          value={generateAt}
          onChange={(e) => setGenerateAt(e.target.value)}
          placeholder="08:45"
          disabled={!autoEnabled}
          className="w-20 rounded border border-neutral-300 px-2 py-1 disabled:opacity-40"
        />
        <span>生成昨日简报</span>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={autoPublish}
            onChange={(e) => setAutoPublish(e.target.checked)}
            disabled={!autoEnabled}
          />
          自动发到
        </label>
        <select
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          disabled={!autoEnabled || !autoPublish}
          className="rounded border border-neutral-300 px-2 py-1 disabled:opacity-40"
        >
          <option value="">（选择频道）</option>
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="rounded bg-neutral-900 px-3 py-1 text-white disabled:opacity-40"
        >
          {busy ? "保存中…" : "保存"}
        </button>
      </div>
      <p className="text-[11px] text-neutral-400">
        时间为业务时区（{tz}）；错过时刻会在当天稍后补跑；每来源每天至多一份（按日去重）。
        {!autoPublish && autoEnabled && " 未勾选自动发：出图后停在「待确认」，由人在群报详情点 ③ 发布。"}
      </p>
      {msg && <p className="text-xs text-neutral-600">{msg}</p>}
    </div>
  );
}

export function SourcesManager({
  sources,
  channels,
  tz,
}: {
  sources: SourceRow[];
  channels: { id: number; label: string }[];
  /** Business timezone (APP_TZ) the daily generateAt is read in. */
  tz: string;
}) {
  const [label, setLabel] = useState("");
  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [checks, setChecks] = useState<Record<string, { ok: boolean; text: string } | null>>({});

  async function call(
    step: string,
    path: string,
    init?: RequestInit,
    successText: string | ((data: Record<string, unknown>) => string) = "操作成功",
  ) {
    setBusy(step);
    setMsg(null);
    try {
      const res = await fetch(path, init);
      const data = await res.json();
      if (res.ok) {
        setMsg({ ok: true, text: typeof successText === "string" ? successText : successText(data) });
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

  // Connection check: what Telegram says about the webhook, next to what the pool says.
  async function check(id: string) {
    setBusy(`chk-${id}`);
    setChecks((c) => ({ ...c, [id]: null }));
    let result: { ok: boolean; text: string };
    try {
      const res = await fetch(`/api/group-report/sources/${id}/check`, { method: "POST" });
      const d = (await res.json()) as {
        error?: string;
        webhook?: { ok: boolean; url?: string; pending_update_count?: number; last_error_message?: string; error?: string };
        pool?: { total: number; windowSize: number; ordinary: number };
      };
      const w = d.webhook;
      if (!res.ok || !w || !d.pool) {
        result = { ok: false, text: d.error ?? "检查失败" };
      } else {
        // The pool is ours to read whatever Telegram answers — it is shown either way.
        const poolLine = `池子 ${d.pool.total} 条，最近 ${d.pool.windowSize} 条里普通消息 ${d.pool.ordinary} 条`;
        result = !w.ok
          ? { ok: false, text: [`Telegram：${w.error}`, poolLine].join("；") }
          : {
              ok: true,
              text: [
                w.url ? `webhook → ${w.url}` : "未设置 webhook（点「注册 webhook」）",
                `待投递 ${w.pending_update_count ?? 0} 条`,
                w.last_error_message ? `最近投递错误：${w.last_error_message}` : "无投递错误",
                poolLine,
              ].join("；"),
            };
      }
    } catch {
      result = { ok: false, text: "网络错误，请稍后重试" };
    }
    setChecks((c) => ({ ...c, [id]: result }));
    setBusy(null);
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
                <th className="px-4 py-2 font-medium">采集</th>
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
                    <AutoConfig row={s} channels={channels} tz={tz} />
                  </td>
                  <td className="px-4 py-3 text-neutral-600">{s.chatId ?? "（任意群）"}</td>
                  <td className="px-4 py-3 text-neutral-500">
                    {s.registeredAt ? s.registeredAt : <span className="text-amber-600">未注册</span>}
                  </td>
                  <td className="px-4 py-3 text-xs text-neutral-500">
                    <Health row={s} onCheck={() => void check(s.id)} checking={busy === `chk-${s.id}`} />
                    {checks[s.id] && (
                      <p
                        className={`mt-1 break-all text-neutral-600 ${
                          checks[s.id]!.ok ? "" : "text-red-600"
                        }`}
                      >
                        {checks[s.id]!.text}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        s.enabled ? "bg-green-100 text-green-700" : "bg-neutral-100 text-neutral-500"
                      }`}
                    >
                      {s.enabled ? "启用" : "停用"}
                    </span>
                    {s.autoEnabled && (
                      <span className="ml-1 rounded bg-blue-100 px-2 py-0.5 text-xs text-blue-700">
                        自动 {s.generateAt}
                        {!s.autoPublish && <span className="text-blue-500">（出图后待确认）</span>}
                      </span>
                    )}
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
                            (d) =>
                              d.webhook === "deleted"
                                ? "已删除（webhook 已注销）"
                                : `已删除，但 webhook 注销失败：${d.webhookError ?? "未知错误"}——Telegram 仍会向旧地址推送，可用该 Bot 的 token 手动调 deleteWebhook`,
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

const HINTS = {
  privacy:
    "注册已满 1 小时，却只收到命令 / @提及 / 回复 Bot 的消息——当前只能收到 @Bot 与回复 Bot 的消息。请群主在 @BotFather 用 /setprivacy 关闭隐私模式，再把 Bot 踢出群重新拉入。",
  silent: "注册已满 1 小时，一条消息都没收到：确认 Bot 已在目标群里、webhook 可达（点「连接检查」）。",
};

function Health({ row, onCheck, checking }: { row: SourceRow; onCheck: () => void; checking: boolean }) {
  const scope = row.poolWindow < row.poolTotal ? `最近 ${row.poolWindow} 条里` : "其中";
  return (
    <div className="space-y-1">
      <p>
        {row.poolTotal === 0
          ? "尚无消息"
          : `最后收到 ${row.lastReceivedAt} · 共 ${row.poolTotal} 条，${scope}普通消息 ${row.poolOrdinary} 条`}
      </p>
      {row.hint && (
        <p className="rounded bg-amber-50 p-2 text-amber-700">
          {HINTS[row.hint]}
          <Link href="/group-report#import" className="ml-1 underline">
            手动导入
          </Link>
          可先补一份。
        </p>
      )}
      <button
        type="button"
        disabled={checking}
        onClick={onCheck}
        className="text-neutral-900 hover:underline disabled:opacity-30"
      >
        {checking ? "检查中…" : "连接检查"}
      </button>
    </div>
  );
}
