// Tiptap extension set, constrained to formats the Telegram HTML serializer
// supports. StarterKit v3 already bundles Bold/Italic/Underline/Strike/Code/
// CodeBlock/Link, so we only disable the node types we do NOT handle
// (headings, lists, blockquote, hr) and add a custom TgSpoiler mark + placeholder.

import { Mark, mergeAttributes } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";

export const TgSpoiler = Mark.create({
  name: "tgSpoiler",
  inclusive: false,
  parseHTML: () => [{ tag: "span.tg-spoiler" }],
  renderHTML: ({ HTMLAttributes }) => [
    "span",
    mergeAttributes(HTMLAttributes, { class: "tg-spoiler" }),
    0,
  ],
});

export function buildEditorExtensions() {
  return [
    StarterKit.configure({
      heading: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      blockquote: false,
      horizontalRule: false,
      link: { openOnClick: false },
    }),
    TgSpoiler,
    Placeholder.configure({ placeholder: "撰写要发布到频道的内容…" }),
  ];
}
