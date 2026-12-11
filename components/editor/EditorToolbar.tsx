"use client";

import type { Editor } from "@tiptap/react";

const BTN = "px-2 py-1 rounded border border-neutral-300 text-sm hover:bg-neutral-100 disabled:opacity-30";
const BTN_ON = "bg-neutral-900 text-white border-neutral-900 hover:bg-neutral-900";

function Toggle({
  active,
  onClick,
  children,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  title: string;
}) {
  return (
    <button
      type="button"
      title={title}
      className={`${BTN} ${active ? BTN_ON : ""}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function EditorToolbar({
  editor,
  onFindReplace,
}: {
  editor: Editor;
  onFindReplace: () => void;
}) {
  if (!editor) return null;
  return (
    <div className="flex flex-wrap gap-1 rounded-t-lg border border-neutral-300 bg-neutral-50 p-2">
      <Toggle title="加粗" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
        <strong>B</strong>
      </Toggle>
      <Toggle title="斜体" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
        <em>I</em>
      </Toggle>
      <Toggle title="下划线" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
        <span className="underline">U</span>
      </Toggle>
      <Toggle title="删除线" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
        <span className="line-through">S</span>
      </Toggle>
      <Toggle title="行内代码" active={editor.isActive("code")} onClick={() => editor.chain().focus().toggleCode().run()}>
        {"</>"}
      </Toggle>
      <Toggle title="代码块" active={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
        Block
      </Toggle>
      <Toggle title="剧透" active={editor.isActive("tgSpoiler")} onClick={() => editor.chain().focus().toggleMark("tgSpoiler").run()}>
        剧透
      </Toggle>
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
      <button type="button" title="查找替换（Ctrl+F）" className={`${BTN} ml-auto`} onClick={onFindReplace}>
        替换
      </button>
    </div>
  );
}
