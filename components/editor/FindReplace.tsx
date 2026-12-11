"use client";

import { useState } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { countText, replaceText } from "@/lib/editor/find-replace";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

const INPUT =
  "rounded border border-neutral-300 px-2 py-1 text-sm outline-none focus:border-neutral-900";

/** The selected text, when it lies within a single block. */
function selectedText(editor: Editor): string {
  const { from, to } = editor.state.selection;
  if (from === to) return "";
  const start = editor.state.doc.resolve(from);
  return start.sameParent(editor.state.doc.resolve(to))
    ? editor.state.doc.textBetween(from, to, "\n")
    : "";
}

/** Where the n-th top-level block begins. */
function blockStart(editor: Editor, index: number): number {
  const { doc } = editor.state;
  let pos = 1;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}

export function FindReplace({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  // Opening the panel with a word selected starts the search from that word.
  const [search, setSearch] = useState(() => selectedText(editor));
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const hits = useEditorState({
    editor,
    selector: ({ editor }) =>
      search ? countText(editor.getJSON() as TiptapDoc, search, { caseSensitive }) : 0,
  });

  function replaceAll() {
    const before = editor.getJSON() as TiptapDoc;
    const { doc: after, count } = replaceText(before, search, replacement, { caseSensitive });
    if (count === 0) return;
    // One transaction, so a single Ctrl+Z takes the whole replacement back.
    // The caret goes to the first block that changed, in view.
    const first = after.content?.findIndex((node, i) => node !== before.content?.[i]) ?? -1;
    editor
      .chain()
      .setContent(after)
      .setTextSelection(blockStart(editor, first))
      .scrollIntoView()
      .run();
    setDone(count);
  }

  const hint = done !== null
    ? `已替换 ${done} 处，Ctrl+Z 可撤销`
    : !search
      ? "输入要查找的文字"
      : hits === 0
        ? "没有找到"
        : `找到 ${hits} 处`;

  return (
    <div
      className="flex flex-wrap items-center gap-2 border border-t-0 border-neutral-300 bg-neutral-50 px-2 py-2"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <input
        autoFocus
        placeholder="查找"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setDone(null);
        }}
        className={`${INPUT} w-32`}
      />
      <span className="text-neutral-400">→</span>
      <input
        placeholder="替换为"
        value={replacement}
        onChange={(e) => {
          setReplacement(e.target.value);
          setDone(null);
        }}
        className={`${INPUT} w-32`}
      />
      <label className="flex items-center gap-1 text-xs text-neutral-600">
        <input
          type="checkbox"
          checked={caseSensitive}
          onChange={(e) => {
            setCaseSensitive(e.target.checked);
            setDone(null);
          }}
        />
        区分大小写
      </label>
      <button
        type="button"
        onClick={replaceAll}
        disabled={!search || hits === 0}
        className="rounded bg-neutral-900 px-3 py-1 text-sm font-medium text-white disabled:opacity-40"
      >
        全部替换
      </button>
      <span className={`text-xs ${done !== null ? "text-green-700" : "text-neutral-500"}`}>
        {hint}
      </span>
      <button
        type="button"
        title="关闭（Esc）"
        onClick={onClose}
        className="ml-auto px-1 text-neutral-400 hover:text-neutral-900"
      >
        ×
      </button>
    </div>
  );
}
