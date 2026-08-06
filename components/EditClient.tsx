"use client";

import { useEffect, useRef, useState } from "react";
import { PostEditor } from "@/components/editor/PostEditor";
import { MediaGroupEditor } from "@/components/editor/MediaGroupEditor";
import { InlineButtonEditor } from "@/components/editor/InlineButtonEditor";
import { CharCounter } from "@/components/editor/CharCounter";
import { MessagePreview } from "@/components/editor/MessagePreview";
import { tiptapToPlainText } from "@/lib/telegram/html-serializer";
import { cleanButtons, type ButtonDef, type MediaRef } from "@/lib/telegram/payload";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

const EMPTY_DOC: TiptapDoc = { type: "doc", content: [{ type: "paragraph" }] };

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
}: {
  id: string;
  channels: ChannelOption[];
  initialDoc: TiptapDoc;
  initialMedia: MediaRef[];
  initialButtons: ButtonDef[][] | null;
  initialStatus: string;
  initialScheduledAt: string | null;
  initialChannelId: number | null;
}) {
  const [doc, setDoc] = useState<TiptapDoc>(initialDoc ?? EMPTY_DOC);
  const [media, setMedia] = useState<MediaRef[]>(initialMedia ?? []);
  const [buttons, setButtons] = useState<ButtonDef[][]>(initialButtons ?? []);
  const [channelId, setChannelId] = useState<number | null>(initialChannelId);
  const [status, setStatus] = useState(initialStatus);
  const [scheduledAt, setScheduledAt] = useState(initialScheduledAt?.slice(0, 16) ?? "");
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const textLen = tiptapToPlainText(doc).length;
  const limit = media.length > 0 ? 1024 : 4096;
  const overLimit = textLen > limit;
  const empty = textLen === 0 && media.length === 0;
  const noChannel = channelId === null;

  function saveBody() {
    return JSON.stringify({
      contentJson: doc,
      mediaJson: media,
      buttonsJson: cleanButtons(buttons),
      channelId,
    });
  }

  // debounced autosave
  useEffect(() => {
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaving(true);
      try {
        const res = await fetch(`/api/posts/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: saveBody(),
        });
        if (res.ok) {
          dirty.current = false;
          setSavedAt(new Date().toLocaleTimeString());
        }
      } finally {
        setSaving(false);
      }
    }, 800);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, media, buttons, channelId, id]);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, []);

  async function saveNow() {
    await fetch(`/api/posts/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: saveBody(),
    });
    dirty.current = false;
  }

  async function call(
    method: "publish" | "retry" | "retract" | "schedule" | "edit-message",
    body?: unknown,
  ) {
    setBusy(true);
    setMsg(null);
    try {
      if (method === "publish" || method === "retry") await saveNow();
      const res = await fetch(`/api/posts/${id}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : "{}",
      });
      const data = await res.json();
      if (res.ok) {
        if (method === "publish" || method === "retry") setStatus("PUBLISHED");
        if (method === "retract") setStatus("DRAFT");
        if (method === "schedule") setStatus("SCHEDULED");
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
          <button
            type="button"
            onClick={() => call("publish")}
            disabled={busy || overLimit || empty || noChannel}
            className="rounded-lg bg-neutral-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            立即发布
          </button>
          {status === "FAILED" && (
            <button
              type="button"
              onClick={() => call("retry")}
              disabled={busy}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
            >
              重试
            </button>
          )}
          {status === "PUBLISHED" && (
            <button
              type="button"
              onClick={() => call("edit-message")}
              disabled={busy}
              className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
              title="原地修改 Telegram 上那条已发消息（message_id 不变）"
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
          <span className="text-xs text-neutral-400">状态：{status}</span>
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
            disabled={busy || !scheduledAt || empty || noChannel}
            className="rounded-lg border border-neutral-300 px-4 py-2 text-sm text-neutral-700 disabled:opacity-40"
          >
            定时发布
          </button>
          <span className="text-xs text-neutral-400">由 cron 每分钟轮询到期后发送</span>
        </div>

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
        {overLimit && <p className="text-xs text-red-600">内容超出字数上限，无法发布。</p>}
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
    case "edit-message": return "原地更新";
    default: return "操作";
  }
}
