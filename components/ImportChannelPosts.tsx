"use client";

// "导入频道已有消息" on the posts list. The operator forwards channel posts to
// the publishing bot, picks one of its bindings and clicks; every forwarded post
// becomes a normal PUBLISHED post, linked straight to its editor.

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Report {
  ok: true;
  botUsername: string;
  imported: { id: string; channelId: number; messageId: number; title: string; note?: string }[];
  skipped: { messageId: number | null; reason: string }[]; // null = not a channel post
  more: boolean; // one page per click; the inbox may hold further forwards
}

type State = Report | { ok: false; error: string } | null;

export function ImportChannelPosts({
  channels,
  current,
}: {
  channels: { id: number; label: string }[];
  current: number | null;
}) {
  const router = useRouter();
  const [channelId, setChannelId] = useState(String(current ?? channels[0]?.id ?? ""));
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<State>(null);

  async function run() {
    setBusy(true);
    setState(null);
    try {
      const res = await fetch("/api/posts/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channelId: Number(channelId) }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<Report> & { error?: string };
      if (res.ok && data.ok === true) {
        const report: Report = {
          ok: true,
          botUsername: data.botUsername ?? "",
          imported: data.imported ?? [],
          skipped: data.skipped ?? [],
          more: data.more ?? false,
        };
        setState(report);
        if (report.imported.length > 0) router.refresh();
      } else {
        setState({ ok: false, error: data.error ?? "导入失败" });
      }
    } catch {
      setState({ ok: false, error: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  const found = state?.ok ? state.imported.length > 0 : false;
  const labelOf = (id: number) => channels.find((c) => c.id === id)?.label ?? `频道 #${id}`;

  return (
    <>
      <div className="flex items-center gap-1">
        <select
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
          className="rounded-lg border border-neutral-200 bg-white px-2 py-1.5 text-sm text-neutral-600"
        >
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={run}
          disabled={busy || !channelId}
          title="先在 Telegram 里把频道帖子转发给这个频道的机器人（需先点一次「启动」），再点这里导入。会导入该机器人收到的全部转发；相册请整体转发"
          className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-600 hover:border-neutral-400 disabled:opacity-40"
        >
          {busy ? "导入中…" : "导入频道已有消息"}
        </button>
      </div>

      {state && (
        <div
          className={`basis-full rounded-xl p-3 text-sm ${
            !state.ok
              ? "bg-red-50 text-red-600"
              : found
                ? "bg-green-50 text-green-700"
                : "bg-neutral-100 text-neutral-600"
          }`}
        >
          {!state.ok && <p>{state.error}</p>}
          {state.ok && !found && state.skipped.length === 0 && (
            <p>
              没读到新的转发消息。请先在 Telegram 里把帖子转发给 @{state.botUsername}
              （需先点一次启动），再点导入。
            </p>
          )}
          <ul className="space-y-1">
            {state.ok &&
              state.imported.map((p) => (
                <li key={p.id}>
                  已导入 #{p.id}「{p.title}」
                  {p.channelId !== Number(channelId) && `（${labelOf(p.channelId)}）`} ·{" "}
                  <a href={`/posts/${p.id}/edit`} className="underline">
                    编辑
                  </a>
                  {p.note && <span className="text-amber-700"> · {p.note}</span>}
                </li>
            ))}
            {state.ok &&
              state.skipped.map((s, i) => (
                <li key={`skip-${i}`} className="text-amber-700">
                  {s.messageId !== null && `消息 ${s.messageId} 未导入：`}
                  {s.reason}
                </li>
              ))}
            {state.ok && state.more && <li>机器人收件箱里可能还有更多转发，请再点一次导入。</li>}
          </ul>
        </div>
      )}
    </>
  );
}
