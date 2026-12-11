"use client";

import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import { buildEditorExtensions } from "@/lib/editor/schema";
import { EditorToolbar } from "./EditorToolbar";
import { FindReplace } from "./FindReplace";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

export function PostEditor({
  initialDoc,
  onUpdate,
}: {
  initialDoc: TiptapDoc;
  onUpdate: (doc: TiptapDoc) => void;
}) {
  const [findOpen, setFindOpen] = useState(false);

  const editor = useEditor({
    extensions: buildEditorExtensions(),
    content: initialDoc,
    // Explicit so Tiptap doesn't log its "immediatelyRender defaults to false"
    // Next.js hint. false is the SSR-safe default (the editor hydrates rather
    // than rendering immediately).
    immediatelyRender: false,
    onUpdate: ({ editor }) => onUpdate(editor.getJSON() as TiptapDoc),
    editorProps: {
      attributes: {
        class:
          "min-h-[200px] rounded-b-lg border border-t-0 border-neutral-300 p-3 text-sm leading-relaxed",
      },
      // The browser's own find bar cannot edit — Ctrl+F opens replace instead.
      handleKeyDown: (_, event) => {
        if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key === "f") {
          setFindOpen(true);
          return true;
        }
        return false;
      },
    },
  });

  if (!editor) return null;

  return (
    <div>
      <EditorToolbar editor={editor} onFindReplace={() => setFindOpen((open) => !open)} />
      {findOpen && <FindReplace editor={editor} onClose={() => setFindOpen(false)} />}
      <EditorContent editor={editor} />
    </div>
  );
}
