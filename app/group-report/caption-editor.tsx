"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useEditor, EditorContent } from "@tiptap/react";
import { buildCaptionExtensions } from "@/lib/editor/schema";
import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import { limitFor } from "@/lib/telegram/constraints";

const BTN = "px-2 py-1 rounded border border-neutral-300 text-sm hover:bg-neutral-100 disabled:opacity-30";
const BTN_ON = "bg-neutral-900 text-white border-neutral-900 hover:bg-neutral-900";

/**
 * The caption of a group report, editable until a Post carries it. Only bold,
 * italic and links exist here (buildCaptionExtensions), so nothing can be typed
 * that the save would refuse; pasted content is parsed against that same
 * schema, so a heading or underline from elsewhere lands as plain paragraphs.
 * The length rule is the caption's (with an image, ≤ limitFor(true)).
 */
export function CaptionEditor({
  reportId,
  captionDoc,
}: {
  reportId: string;
  captionDoc: TiptapDoc;
}) {
  const router = useRouter();
  // The baseline is what the editor made of the stored doc, in the editor's own
  // serialization — not JSON.stringify(captionDoc): Postgres jsonb reorders keys,
  // so the two strings differ while the content is identical.
  const [savedJson, setSavedJson] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [, setTick] = useState(0);

  const editor = useEditor({
    extensions: buildCaptionExtensions(),
    content: captionDoc,
    // Explicit so Tiptap doesn't log its "immediatelyRender defaults to false"
    // Next.js hint. false is the SSR-safe default (the editor hydrates rather
    // than rendering immediately).
    immediatelyRender: false,
    onCreate: ({ editor }) => setSavedJson(JSON.stringify(editor.getJSON())),
    onUpdate: () => setTick((n) => n + 1),
    editorProps: {
      attributes: {
        class: "min-h-[120px] rounded-b-lg border border-t-0 border-neutral-300 p-3 text-sm leading-relaxed",
      },
    },
  });

  const doc = editor ? (editor.getJSON() as TiptapDoc) : null;
  const plain = doc ? tiptapToPlainText(doc) : "";
  const limit = limitFor(true);
  const empty = plain.trim().length === 0;
  const over = plain.length > limit;
  // "dirty" is derived (editor ≠ last successful save), never a flag.
  const dirty = savedJson !== null && doc !== null && JSON.stringify(doc) !== savedJson;

  async function save() {
    if (!doc || empty || over) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/group-report/runs/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ captionDoc: doc }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setMessage(data.error ?? `保存失败（HTTP ${res.status}）`);
        return;
      }
      setSavedJson(JSON.stringify(doc));
      setMessage(`已保存（${plain.length}/${limit}）— 转帖发布的就是这一份`);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  if (!editor) return null;

  return (
    <div>
      <div className="flex flex-wrap gap-1 rounded-t-lg border border-neutral-300 bg-neutral-50 p-2">
        <button
          type="button"
          title="加粗"
          className={`${BTN} ${editor.isActive("bold") ? BTN_ON : ""}`}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          title="斜体"
          className={`${BTN} ${editor.isActive("italic") ? BTN_ON : ""}`}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          title="插入链接"
          className={BTN}
          onClick={() => {
            const url = window.prompt("链接 URL（含 https://）");
            if (url) editor.chain().focus().setLink({ href: url }).run();
          }}
        >
          Link
        </button>
        {editor.isActive("link") && (
          <button type="button" className={BTN} onClick={() => editor.chain().focus().unsetLink().run()}>
            取消链接
          </button>
        )}
      </div>
      <EditorContent editor={editor} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={message?.startsWith("已保存") ? "text-neutral-500" : "text-red-600"}>
          {message ?? (dirty ? "有未保存的修改" : "")}
        </span>
        <div className="flex items-center gap-2">
          <span className={over || empty ? "font-medium text-red-600" : "text-neutral-400"}>
            {plain.length} / {limit}
            {empty ? "（文案不能为空）" : over ? "（超限）" : ""}
          </span>
          <button
            type="button"
            className="rounded border border-neutral-900 bg-neutral-900 px-3 py-1 text-neutral-50 hover:bg-neutral-800 disabled:opacity-30"
            disabled={saving || !dirty || empty || over}
            onClick={save}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
