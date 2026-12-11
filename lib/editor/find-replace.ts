// Find & replace over a Tiptap doc: plain JSON in, plain JSON out.
//
// Text is stored in runs — one text node per change of formatting — so a
// match can straddle two nodes ("综" bold, "合" plain). Each textblock is
// therefore flattened to single characters that remember their marks, the
// match is run over that one line, and the block is rebuilt from the result.
// Blocks without a match come back as the same object; the input is never
// mutated.

import type { TiptapDoc, TiptapMark, TiptapNode } from "@/lib/telegram/html-serializer";

export interface MatchOptions {
  /** Default false: "abc" also finds "ABC". */
  caseSensitive?: boolean;
}

/** One inline slot of a textblock. */
type Slot =
  | { kind: "char"; ch: string; key: string; marks?: TiptapMark[] }
  | { kind: "break" }
  // An inline we cannot look into (a mention, say): opaque, and nothing may
  // match across it.
  | { kind: "node"; node: TiptapNode };

const TEXTBLOCKS = new Set(["paragraph", "codeBlock"]);

/** The marks of a run, as a value two runs can be compared by. */
function markKey(marks?: TiptapMark[]): string {
  return JSON.stringify(marks ?? []);
}

function flatten(block: TiptapNode): Slot[] {
  const slots: Slot[] = [];
  for (const child of block.content ?? []) {
    if (child.type === "hardBreak") {
      slots.push({ kind: "break" });
    } else if (child.type === "text") {
      const marks = child.marks?.length ? child.marks : undefined;
      const key = markKey(marks);
      const text = child.text ?? "";
      // By UTF-16 unit, so that a slot index is also an offset in the line.
      for (let i = 0; i < text.length; i++) {
        slots.push({ kind: "char", ch: text[i], key, marks });
      }
    } else {
      slots.push({ kind: "node", node: child });
    }
  }
  return slots;
}

/** Fold slots back into nodes: one text node per unbroken run of marks. */
function rebuild(block: TiptapNode, slots: Slot[]): TiptapNode {
  const content: TiptapNode[] = [];
  let text = "";
  let key = "";
  let marks: TiptapMark[] | undefined;
  const flush = () => {
    if (!text) return;
    content.push(marks ? { type: "text", text, marks } : { type: "text", text });
    text = "";
  };
  for (const slot of slots) {
    if (slot.kind === "char") {
      if (text && slot.key !== key) flush();
      key = slot.key;
      marks = slot.marks;
      text += slot.ch;
    } else {
      flush();
      content.push(slot.kind === "break" ? { type: "hardBreak" } : slot.node);
    }
  }
  flush();
  const out: TiptapNode = { ...block };
  if (content.length) out.content = content;
  else delete out.content;
  return out;
}

function matcher(search: string, caseSensitive: boolean): RegExp | null {
  if (!search) return null;
  // The search is literal, never a pattern.
  return new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), caseSensitive ? "g" : "gi");
}

/** [start, end) of each match, as slot offsets. */
function hits(slots: Slot[], re: RegExp): [number, number][] {
  const line = slots.map((s) => (s.kind === "char" ? s.ch : "\n")).join("");
  const found: [number, number][] = [];
  for (const m of line.matchAll(re)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (slots.slice(start, end).some((s) => s.kind === "node")) continue;
    found.push([start, end]);
  }
  return found;
}

function replacementSlots(text: string, key: string, marks?: TiptapMark[]): Slot[] {
  const slots: Slot[] = [];
  for (const ch of text) {
    slots.push(ch === "\n" ? { kind: "break" } : { kind: "char", ch, key, marks });
  }
  return slots;
}

function replaceBlock(
  block: TiptapNode,
  re: RegExp,
  replacement: string | null,
): { node: TiptapNode; count: number } {
  const slots = flatten(block);
  const found = hits(slots, re);
  if (replacement === null || found.length === 0) return { node: block, count: found.length };

  const out: Slot[] = [];
  let pos = 0;
  for (const [start, end] of found) {
    for (let i = pos; i < start; i++) out.push(slots[i]);
    // The replacement wears the marks of the first character it covers.
    const first = slots
      .slice(start, end)
      .find((s): s is Extract<Slot, { kind: "char" }> => s.kind === "char");
    out.push(...replacementSlots(replacement, first?.key ?? markKey(), first?.marks));
    pos = end;
  }
  for (let i = pos; i < slots.length; i++) out.push(slots[i]);
  return { node: rebuild(block, out), count: found.length };
}

function walk(
  node: TiptapNode,
  re: RegExp,
  replacement: string | null,
): { node: TiptapNode; count: number } {
  if (TEXTBLOCKS.has(node.type)) return replaceBlock(node, re, replacement);
  if (!node.content) return { node, count: 0 };

  let count = 0;
  let changed = false;
  const content = node.content.map((child) => {
    const result = walk(child, re, replacement);
    count += result.count;
    if (result.node !== child) changed = true;
    return result.node;
  });
  return changed ? { node: { ...node, content }, count } : { node, count };
}

function apply(
  doc: TiptapDoc,
  search: string,
  replacement: string | null,
  options?: MatchOptions,
): { doc: TiptapDoc; count: number } {
  const re = matcher(search, options?.caseSensitive ?? false);
  if (!re) return { doc, count: 0 };
  const result = walk(doc, re, replacement);
  return { doc: result.node as TiptapDoc, count: result.count };
}

/**
 * Replace every match of `search` in the doc's text (never in attributes).
 * `\n` in `replacement` becomes a line break. Returns the new doc — the same
 * object when nothing matched — and how many matches were replaced.
 */
export function replaceText(
  doc: TiptapDoc,
  search: string,
  replacement: string,
  options?: MatchOptions,
): { doc: TiptapDoc; count: number } {
  return apply(doc, search, replacement, options);
}

/** How many matches `search` has in the doc. */
export function countText(doc: TiptapDoc, search: string, options?: MatchOptions): number {
  return apply(doc, search, null, options).count;
}
