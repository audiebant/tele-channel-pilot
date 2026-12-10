// Tiptap doc -> Telegram HTML subset serializer.
//
// Telegram supports a limited HTML tag set under parse_mode=HTML. We render
// only those tags and HTML-escape text. By keeping Tiptap JSON as the canonical
// source and serializing to HTML on send, we avoid the entire UTF-16
// MessageEntity offset problem.
//
// The whole set: b i u s code pre a span.tg-spoiler. Nothing else exists on
// the Telegram side — in particular there is no <br>: every line break (a
// paragraph boundary, a hard break) leaves as a plain "\n".

export interface TiptapMark {
  type: string;
  attrs?: Record<string, unknown>;
}
export interface TiptapNode {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: TiptapNode[];
  marks?: TiptapMark[];
}
export interface TiptapDoc {
  type: "doc";
  content?: TiptapNode[];
}

const MARK_TAG: Record<string, string> = {
  bold: "b",
  italic: "i",
  underline: "u",
  strike: "s",
  code: "code",
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Render one inline node (text / hardBreak) to HTML, applying marks. */
function inlineHtml(node: TiptapNode): string {
  // Telegram's HTML has no <br> ("Unsupported start tag"): a line break is a
  // plain newline, the same one the plain-text length already counts.
  if (node.type === "hardBreak") return "\n";
  if (node.type !== "text") {
    // Unexpected inline container — recurse defensively.
    return (node.content ?? []).map(inlineHtml).join("");
  }
  let inner = escapeHtml(node.text ?? "");
  for (const m of node.marks ?? []) {
    if (m.type === "link") {
      const href = escapeAttr(String(m.attrs?.href ?? ""));
      inner = `<a href="${href}">${inner}</a>`;
    } else if (m.type === "tgSpoiler") {
      inner = `<span class="tg-spoiler">${inner}</span>`;
    } else if (MARK_TAG[m.type]) {
      const tag = MARK_TAG[m.type];
      inner = `<${tag}>${inner}</${tag}>`;
    }
    // unknown marks are ignored (not in our whitelist)
  }
  return inner;
}

/** Concatenate text of a code block (preserving hard breaks as newlines). */
function codeText(node: TiptapNode): string {
  if (node.type === "text") return escapeHtml(node.text ?? "");
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(codeText).join("");
}

/** Render one block node to HTML (no trailing newline). */
function blockHtml(node: TiptapNode): string {
  switch (node.type) {
    case "paragraph":
      return (node.content ?? []).map(inlineHtml).join("");
    case "codeBlock":
      return `<pre><code>${(node.content ?? []).map(codeText).join("")}</code></pre>`;
    default:
      return (node.content ?? []).map(blockHtml).join("");
  }
}

/** Serialize a full Tiptap doc to Telegram HTML. Blocks joined by newline. */
export function tiptapToHtml(doc: TiptapDoc): string {
  return (doc.content ?? []).map(blockHtml).join("\n");
}

/** Plain-text length of a doc (text nodes only, for limit checks). */
function inlinePlain(node: TiptapNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? []).map(inlinePlain).join("");
}
function blockPlain(node: TiptapNode): string {
  if (node.type === "paragraph" || node.type === "codeBlock") {
    return (node.content ?? []).map(inlinePlain).join("");
  }
  return (node.content ?? []).map(blockPlain).join("");
}
export function tiptapToPlainText(doc: TiptapDoc): string {
  return (doc.content ?? []).map(blockPlain).join("\n");
}
