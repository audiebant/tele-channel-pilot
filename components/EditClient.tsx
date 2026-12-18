"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PostEditor } from "@/components/editor/PostEditor";
import { MediaGroupEditor } from "@/components/editor/MediaGroupEditor";
import { InlineButtonEditor } from "@/components/editor/InlineButtonEditor";
import { CharCounter } from "@/components/editor/CharCounter";
import { MessagePreview } from "@/components/editor/MessagePreview";
import { tiptapToPlainText } from "@/lib/telegram/html-serializer";
import { cleanButtons, contentProblem, type ButtonDef, type MediaRef } from "@/lib/telegram/payload";
import { sendRefusal } from "@/lib/posts/status-gate";
import { toDatetimeLocalValue } from "@/lib/time";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "草稿",
  SCHEDULED: "已排期",
  SENDING: "发送中",
  PUBLISHED: "已发布",
  FAILED: "失败",
};

const EMPTY_DOC: TiptapDoc = { type: "doc", content: [{ type: "paragraph" }] };
const AUTOSAVE_MS = 800;

type Action = "publish" | "retry" | "retract" | "schedule" | "unschedule" | "edit-message";
/** Actions that send or schedule what the database holds — the editor must be saved first. */
const SAVED_CONTENT_FIRST = new Set<Action>(["publish", "retry", "schedule", "edit-message"]);
/** An action that is not a POST to its own path: cancelling shares the schedule route, as DELETE. */
const REQUEST: Partial<Record<Action, [path: string, method: "POST" | "DELETE"]>> = {
  unschedule: ["schedule", "DELETE"],
};
type SaveResult = "saved" | "conflict" | "failed";

/** Everything a save carries. The post is dirty while the editor differs from the last save. */
interface Snapshot {
  doc: TiptapDoc;
  media: MediaRef[];
  buttons: ButtonDef[][];
  channelId: number | null;
}

export interface ChannelOption {
  id: number;
  label: string;
}

export function EditClient({
  id,
  channels,
  initialDoc,
  initialMedia,
  initialButtons,
  initialStatus,
  initialScheduledAt,
  initialChannelId,
  initialUpdatedAt,
}: {
  id: string;
  channels: ChannelOption[];
  initialDoc: TiptapDoc;
  initialMedia: MediaRef[];
  initialButtons: ButtonDef[][] | null;
  initialStatus: string;
  initialScheduledAt: string | null;
  initialChannelId: number | null;
  initialUpdatedAt: string;
}) {
  const [doc, setDoc] = useState<TiptapDoc>(initialDoc ?? EMPTY_DOC);
  const [media, setMedia] = useState<MediaRef[]>(initialMedia ?? []);
  const [buttons, setButtons] = useState<ButtonDef[][]>(initialButtons ?? []);
  const [channelId, setChannelId] = useState<number | null>(initialChannelId);
  const [status, setStatus] = useState(initialStatus);
  // The input is a wall-clock in the browser's zone: showing the UTC wall clock read 8 hours off.
  const [scheduledAt, setScheduledAt] = useState(toDatetimeLocalValue(initialScheduledAt ?? ""));
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const snapshot = useMemo<Snapshot>(
    () => ({ doc, media, buttons, channelId }),
    [doc, media, buttons, channelId],
  );
  const current = useRef(snapshot);
  const saved = useRef(snapshot);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Saves run one at a time, each carrying the `updatedAt` the previous one left.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const version = useRef(initialUpdatedAt);
  // A 409 stops the autosave until the operator chooses reload or overwrite.
  const blocked = useRef(false);

  // The routes' own verdict on this content: a blocked button names the reason they would answer with.
  const problem = contentProblem(doc, media);
  const empty = tiptapToPlainText(doc).length === 0 && media.length === 0;
  const noChannel = channelId === null;
  // Same rule as the routes: a published post is edited in place, one mid-send is left alone.
  const refusal = sendRefusal(status);

  // debounced autosave — only when something changed; opening the page saves nothing
  useEffect(() => {
    current.current = snapshot;
    if (snapshot === saved.current || blocked.current || busy) return;
    timer.current = setTimeout(() => void persist(snapshot), AUTOSAVE_MS);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, busy]);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (current.current !== saved.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  function persist(sent: Snapshot, force = false): Promise<SaveResult> {
    const run = async (): Promise<SaveResult> => {
      if (blocked.current && !force) return "conflict";
      setSaving(true);
      try {
        const res = await fetch(`/api/posts/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contentJson: sent.doc,
            mediaJson: sent.media,
            buttonsJson: cleanButtons(sent.buttons),
            channelId: sent.channelId,
            // No version = unconditional save: that is the operator's explicit "overwrite".
            ...(force ? {} : { updatedAt: version.current }),
          }),
        });
        if (res.status === 409) {
          blocked.current = true;
          setConflict(true);
          return "conflict";
        }
        if (!res.ok) return "failed";
        const data: { updatedAt?: string } = await res.json().catch(() => ({}));
        version.current = data.updatedAt ?? version.current;
        saved.current = sent;
        setSavedAt(new Date().toLocaleTimeString());
        if (force) {
          blocked.current = false;
          setConflict(false);
        }
        return "saved";
      } catch {
        return "failed";
      } finally {
        setSaving(false);
      }
    };
    const next = queue.current.then(run, run);
    queue.current = next.catch(() => undefined);
    return next;
  }

  /** An action sends what the database holds, so this tab's view is saved first — always,
   *  even with nothing unsaved: the save is the version check, so a stale tab is refused
   *  instead of sending content it isn't showing. Behind whatever save is already running. */
  function saveNow(): Promise<SaveResult> {
    return persist(snapshot);
  }

  /** A successful action rewrote the row (status, schedule, message ids, …). Take its
   *  version and state as they are now, so the next save isn't mistaken for a conflict. */
  async function adoptServerState() {
    try {
      const fresh = await fetch(`/api/posts/${id}`).then((r) => r.json());
      if (typeof fresh.updatedAt === "string") version.current = fresh.updatedAt;
      if (typeof fresh.status === "string") setStatus(fresh.status);
      if (fresh.scheduledAt === null || typeof fresh.scheduledAt === "string") {
        setScheduledAt(toDatetimeLocalValue(fresh.scheduledAt ?? ""));
      }
    } catch {
      // Left alone: the next save then answers 409 and the operator reloads.
    }
  }

  async function call(method: Action, body?: unknown) {
    setBusy(true);
    setMsg(null);
    try {
      if (SAVED_CONTENT_FIRST.has(method)) {
        const result = await saveNow();
        if (result !== "saved") {
          setMsg({
            ok: false,
            text:
              result === "conflict"
                ? "内容已在别处被修改，本次操作未执行"
                : "保存失败，本次操作未执行，请稍后重试",
          });
          return;
        }
      }
      const [path, verb] = REQUEST[method] ?? [method, "POST"];
      const res = await fetch(`/api/posts/${id}/${path}`, {
        method: verb,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : "{}",
      });
      const data = await res.json();
      if (res.ok) {
        await adoptServerState();
        setMsg({ ok: true, text: actionLabel(method) + "成功" });
      } else {
        setMsg({ ok: false, text: data.error ?? "操作失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  /** The operator chose the other side's version: drop this tab's unsaved edits and reload. */
  function discardAndReload() {
    saved.current = current.current; // nothing unsaved → no "leave site?" prompt
    window.location.reload();
  }

  async function overwrite() {
    setBusy(true);
    try {
      if ((await persist(snapshot, true)) !== "saved") {
        setMsg({ ok: false, text: "覆盖失败，请稍后重试" });
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveTemplate() {
    const label = window.prompt("模板名称");
    if (!label) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          contentJson: doc,
          mediaJson: media,
          buttonsJson: cleanButtons(buttons),
        }),
      });
      const data = await res.json();
      setMsg(res.ok ? { ok: true, text: "已存为模板" } : { ok: false, text: data.error ?? "保存失败" });
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-4">
        <PostEditor key={id} initialDoc={doc} onUpdate={setDoc} />

        <div className="rounded-2xl border border-neutral-200 bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-neutral-700">媒体（相册）</span>
            <CharCounter doc={doc} hasMedia={media.length > 0} />
          </div>
          <MediaGroupEditor media={media} onChange={setMedia} />
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-4">
          <span className="mb-2 block text-sm font-medium text-neutral-700">Inline 按钮</span>
          <InlineButtonEditor buttons={buttons} onChange={setButtons} />
        </div>

        {conflict && (
          <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            <p>
              这个帖子在别处被修改过（另一个标签页、脚本或导入）。自动保存已暂停，继续保存会覆盖那边的修改。
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={discardAndReload}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800"
              >
                刷新页面，保留那边的修改
              </button>
              <button
                type="button"
                onClick={overwrite}
                disabled={busy}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-800 disabled:opacity-40"
              >
                用这里的内容覆盖
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs text-neutral-500">
            目标频道
            <select
              value={channelId ?? ""}
              onChange={(e) => setChannelId(e.target.value ? Number(e.target.value) : null)}
              className="ml-2 rounded-lg border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-neutral-900"
            >
              <option value="">未选择</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          {!refusal && (
            <button
              type="button"
              onClick={() => call("publish")}
              disabled={busy || problem !== null || noChannel || conflict}
              title={problem ?? undefined}
              className="rounded-lg bg-neutral-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              立即发布
            </button>
          )}
          {status === "FAILED" && (
            <button
              type="button"
              onClick={() => call("retry")}
              disabled={busy || problem !== null || conflict}
              title={problem ?? undefined}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
            >
              重试
            </button>
          )}
          {status === "PUBLISHED" && (
            <button
              type="button"
              onClick={() => call("edit-message")}
              disabled={busy || problem !== null || conflict}
              title={problem ?? "原地修改 Telegram 上那条已发消息（message_id 不变）"}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
            >
              原地更新到频道
            </button>
          )}
          {status === "PUBLISHED" && (
            <button
              type="button"
              onClick={() => call("retract")}
              disabled={busy}
              className="rounded-lg border border-red-200 px-4 py-2 text-sm text-red-600 disabled:opacity-40"
            >
              从频道撤回
            </button>
          )}
          {saving && <span className="text-xs text-neutral-400">保存中…</span>}
          {!saving && savedAt && <span className="text-xs text-neutral-400">已保存 {savedAt}</span>}
          <span className="text-xs text-neutral-400">状态：{STATUS_LABEL[status] ?? status}</span>
          <button
            type="button"
            onClick={saveTemplate}
            disabled={busy || empty}
            className="text-xs text-neutral-500 hover:underline disabled:opacity-40"
          >
            存为模板
          </button>
          <a href={`/posts/${id}/history`} className="ml-auto text-xs text-neutral-500 hover:underline">
            历史
          </a>
        </div>

        {refusal ? (
          status === "SENDING" && <p className="text-xs text-neutral-400">{refusal}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-neutral-200 bg-white p-4">
            <input
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
            />
            <button
              type="button"
              onClick={() => scheduledAt && call("schedule", { scheduledAt: new Date(scheduledAt).toISOString() })}
              disabled={busy || !scheduledAt || problem !== null || noChannel || conflict}
              title={problem ?? undefined}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
            >
              {status === "SCHEDULED" ? "改期" : "定时发布"}
            </button>
            {status === "SCHEDULED" && (
              <button
                type="button"
                onClick={() => call("unschedule")}
                disabled={busy}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
              >
                取消排期
              </button>
            )}
            <span className="text-xs text-neutral-400">由 cron 每分钟轮询到期后发送</span>
          </div>
        )}

        {msg && (
          <div
            className={`rounded-lg p-3 text-sm ${
              msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
            }`}
          >
            {msg.text}
          </div>
        )}
        {noChannel && <p className="text-xs text-amber-600">请先选择目标频道才能发布/排期。</p>}
        {problem && !empty && <p className="text-xs text-red-600">{problem}，无法发送。</p>}
      </div>

      <div>
        <MessagePreview doc={doc} media={media} buttons={buttons} />
      </div>
    </div>
  );
}

function actionLabel(method: string): string {
  switch (method) {
    case "publish": return "发布";
    case "retry": return "重试";
    case "retract": return "撤回";
    case "schedule": return "排期";
    case "unschedule": return "取消排期";
    case "edit-message": return "原地更新";
    default: return "操作";
  }
}
