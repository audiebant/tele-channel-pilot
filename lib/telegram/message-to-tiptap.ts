// Telegram message text + entities -> Tiptap doc — the INBOUND direction, used
// only when claiming a channel post that already exists on Telegram
// (lib/posts/claim.ts).
//
// Telegram entities carry offsets in UTF-16 code units. JS strings ARE UTF-16,
// so `text.slice(offset, offset + length)` needs no offset arithmetic. The
// outbound direction (Tiptap -> HTML) stays entity-free: see html-serializer.ts.

import type { TiptapDoc, TiptapNode, TiptapMark } from "./html-serializer";

export interface TgEntity {
  type: string;
  offset: number;
  length: number;
  url?: string;
}

/** Entity types html-serializer can round-trip, as Tiptap marks. */
const MARK_TYPE: Record<string, string> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strikethrough: "strike",
  spoiler: "tgSpoiler",
  code: "code",
};

// Build a doc for a message body. Entity types outside the serializer's
// whitelist (custom emoji, blockquote, hashtags...) stay as plain text; a
// multi-line `pre` becomes ONE codeBlock. A newline adjacent to a code block is
// the block separator, not an empty paragraph.
export function messageToTiptapDoc(text: string, entities: TgEntity[] = []): TiptapDoc {
  const blocks = splitBlocks(text, entities.filter((e) => e.length > 0));
  return { type: "doc", content: blocks.length > 0 ? blocks : [{ type: "paragraph" }] };
}

function splitBlocks(text: string, entities: TgEntity[]): TiptapNode[] {
  const blocks: TiptapNode[] = [];
  const pres = entities
    .filter((e) => e.type === "pre")
    .sort((a, b) => a.offset - b.offset);

  let pos = 0; // start of the plain run being flushed
  let afterPre = false;

  // Flush the plain run [pos, upto) as one paragraph per line. A newline right
  // after a code block only separates the blocks — it is not an empty paragraph.
  const plain = (upto: number) => {
    let from = pos;
    if (afterPre && text[from] === "\n") from += 1;
    while (from < upto) {
      const nl = text.indexOf("\n", from);
      const end = nl === -1 || nl >= upto ? upto : nl;
      const nodes = inline(text, entities, from, end);
      blocks.push({ type: "paragraph", ...(nodes.length > 0 ? { content: nodes } : {}) });
      from = end + 1;
    }
    pos = upto;
  };

  for (const pre of pres) {
    if (pre.offset < pos || pre.offset >= text.length) continue; // malformed — keep what we have
    plain(pre.offset);
    blocks.push(codeBlock(text.slice(pre.offset, pre.offset + pre.length)));
    pos = pre.offset + pre.length;
    afterPre = true;
  }
  plain(text.length);
  return blocks;
}

/** Text nodes for [from, to), split at every entity edge, each carrying the marks covering it. */
function inline(text: string, entities: TgEntity[], from: number, to: number): TiptapNode[] {
  const active = entities.filter(
    (e) => e.type !== "pre" && e.offset < to && e.offset + e.length > from,
  );
  const cuts = new Set<number>([from, to]);
  for (const e of active) {
    cuts.add(Math.max(from, e.offset));
    cuts.add(Math.min(to, e.offset + e.length));
  }
  const points = [...cuts].sort((a, b) => a - b);

  const nodes: TiptapNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segment = text.slice(a, b);
    if (!segment) continue; // ProseMirror rejects empty text nodes
    const marks: TiptapMark[] = [];
    for (const e of active) {
      if (e.offset <= a && e.offset + e.length >= b) {
        const mark = markFor(e, text.slice(e.offset, e.offset + e.length));
        if (mark) marks.push(mark);
      }
    }
    nodes.push(marks.length > 0 ? { type: "text", text: segment, marks } : { type: "text", text: segment });
  }
  return nodes;
}

/** `covered` is the entity's whole text (not just the segment being marked), so a link split by an overlapping entity keeps its target. */
function markFor(e: TgEntity, covered: string): TiptapMark | null {
  switch (e.type) {
    case "text_link":
      return e.url ? { type: "link", attrs: { href: e.url } } : null;
    case "url":
      return { type: "link", attrs: { href: covered } };
    case "mention":
      return { type: "link", attrs: { href: `https://t.me/${covered.replace(/^@/, "")}` } };
    default: {
      const type = MARK_TYPE[e.type];
      return type ? { type } : null;
    }
  }
}

function codeBlock(code: string): TiptapNode {
  const content: TiptapNode[] = [];
  code.split("\n").forEach((line, i) => {
    if (i > 0) content.push({ type: "hardBreak" });
    if (line) content.push({ type: "text", text: line });
  });
  return { type: "codeBlock", content };
}
