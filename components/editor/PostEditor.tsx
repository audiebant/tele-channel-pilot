"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import { buildEditorExtensions } from "@/lib/editor/schema";
import { EditorToolbar } from "./EditorToolbar";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

export function PostEditor({
  initialDoc,
  onUpdate,
}: {
  initialDoc: TiptapDoc;
  onUpdate: (doc: TiptapDoc) => void;
}) {
  const editor = useEditor({
    extensions: buildEditorExtensions(),
    content: initialDoc,
    onUpdate: ({ editor }) => onUpdate(editor.getJSON() as TiptapDoc),
    editorProps: {
      attributes: {
        class:
          "min-h-[200px] rounded-b-lg border border-t-0 border-neutral-300 p-3 text-sm leading-relaxed",
      },
    },
  });

  if (!editor) return null;

  return (
    <div>
      <EditorToolbar editor={editor} />
      <EditorContent editor={editor} />
    </div>
  );
}
