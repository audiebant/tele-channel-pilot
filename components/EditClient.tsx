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

export function EditClient({
  id,
  initialDoc,
  initialMedia,
  initialButtons,
  initialStatus,
}: {
  id: string;
  initialDoc: TiptapDoc;
  initialMedia: MediaRef[];
  initialButtons: ButtonDef[][] | null;
  initialStatus: string;
}) {
  const [doc, setDoc] = useState<TiptapDoc>(initialDoc ?? EMPTY_DOC);
  const [media, setMedia] = useState<MediaRef[]>(initialMedia ?? []);
  const [buttons, setButtons] = useState<ButtonDef[][]>(initialButtons ?? []);
  const [status, setStatus] = useState(initialStatus);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishMsg, setPublishMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const textLen = tiptapToPlainText(doc).length;
  const limit = media.length > 0 ? 1024 : 4096;
  const overLimit = textLen > limit;
  const empty = textLen === 0 && media.length === 0;

  function saveBody() {
    return JSON.stringify({
      contentJson: doc,
      mediaJson: media,
      buttonsJson: cleanButtons(buttons),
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
  }, [doc, media, buttons, id]);

  // leave confirmation while unsaved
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

  async function publish() {
    setPublishing(true);
    setPublishMsg(null);
    try {
      await saveNow();
      const res = await fetch(`/api/posts/${id}/publish`, { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setStatus("PUBLISHED");
        setPublishMsg({ ok: true, text: "发布成功" });
      } else {
        setStatus("FAILED");
        setPublishMsg({ ok: false, text: data.error ?? "发布失败" });
      }
    } catch {
      setPublishMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setPublishing(false);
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
          <button
            type="button"
            onClick={publish}
            disabled={publishing || overLimit || empty}
            className="rounded-lg bg-neutral-900 px-5 py-2 text-sm font-medium text-white disabled:opacity-40"
          >
            {publishing ? "发布中…" : "立即发布"}
          </button>
          {saving && <span className="text-xs text-neutral-400">保存中…</span>}
          {!saving && savedAt && (
            <span className="text-xs text-neutral-400">已保存 {savedAt}</span>
          )}
          <span className="text-xs text-neutral-400">状态：{status}</span>
        </div>

        {publishMsg && (
          <div
            className={`rounded-lg p-3 text-sm ${
              publishMsg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
            }`}
          >
            {publishMsg.text}
          </div>
        )}
        {overLimit && <p className="text-xs text-red-600">内容超出字数上限，无法发布。</p>}
      </div>

      <div>
        <MessagePreview doc={doc} media={media} buttons={buttons} />
      </div>
    </div>
  );
}
