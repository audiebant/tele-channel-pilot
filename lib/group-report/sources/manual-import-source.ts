// ManualImportSource — V1 MessageSource: parses pasted chat text into
// NormalizedGroupMessage[]. Two accepted shapes:
//   1. JSON array: [{"sender": "阿明", "timestamp": "2026-09-22T10:23:11+08:00", "text": "…"}]
//   2. Plain text: blank-line separated blocks; the first line of each block is
//      the sender, optionally suffixed with "HH:mm" or an ISO date; remaining
//      lines are the message body. (The natural shape of a Telegram copy-paste.)
// Valid JSON that is not a well-shaped message array is a hard error — we do
// not silently garbage-parse it as text.

import { z } from "zod";
import type { NormalizedGroupMessage } from "../types";
import type { GroupMessageSource, ManualImportInput } from "./message-source";

const MAX_MESSAGES = 2000;
const MAX_RAW_CHARS = 200 * 1024;

const JsonMessage = z.object({
  sender: z.string().min(1),
  timestamp: z.string().optional(),
  text: z.string(),
});

export type ParseManualImportResult =
  | { ok: true; messages: NormalizedGroupMessage[]; raws: unknown[] }
  | { ok: false; message: string };

// "阿明 10:23" / "阿明 9:05"
const CLOCK_RE = /\s(\d{1,2}:\d{2})$/;
// "阿明 2026-09-22" / "阿明 2026-09-22 10:23" / "阿明 2026-09-22T10:23:11"
const ISO_RE = /\s(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?)$/;

function parseSenderLine(line: string, now: Date): { sender: string; sentAt: Date | null } {
  // ISO suffix first — more specific (a date line also ends with a clock time).
  const iso = line.match(ISO_RE);
  if (iso) {
    const sender = line.slice(0, iso.index).trim();
    const normalized =
      iso[1].length === 10 ? `${iso[1]}T00:00:00` : iso[1].replace(" ", "T");
    const t = Date.parse(normalized);
    if (sender && !isNaN(t)) return { sender, sentAt: new Date(t) };
  }
  const clock = line.match(CLOCK_RE);
  if (clock) {
    const [h, m] = clock[1].split(":").map(Number);
    const sender = line.slice(0, clock.index).trim();
    if (sender && h < 24 && m < 60) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
      return { sender, sentAt: at };
    }
  }
  return { sender: line.trim(), sentAt: null };
}

function parseJsonPath(data: unknown): ParseManualImportResult {
  if (!Array.isArray(data)) {
    return { ok: false, message: "JSON 导入必须是消息数组（[{sender, timestamp?, text}]）" };
  }
  const parsed = z.array(JsonMessage).safeParse(data);
  if (!parsed.success) {
    return { ok: false, message: "JSON 消息格式不正确，需要 [{sender, timestamp?, text}]" };
  }
  if (parsed.data.length === 0) {
    return { ok: false, message: "没有解析出任何消息" };
  }
  if (parsed.data.length > MAX_MESSAGES) {
    return { ok: false, message: `消息过多（上限 ${MAX_MESSAGES} 条）` };
  }
  const messages = parsed.data.map((m) => ({
    sender: m.sender,
    sentAt: m.timestamp ? safeDate(m.timestamp) : null,
    text: m.text,
    raw: m,
  }));
  return { ok: true, messages, raws: parsed.data };
}

function safeDate(s: string): Date | null {
  const t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}

function parseTextPath(raw: string, now: Date): ParseManualImportResult {
  const blocks = raw
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
  if (blocks.length === 0) {
    return { ok: false, message: "没有解析出任何消息：请用空行分隔每条消息，每块第一行是昵称" };
  }
  if (blocks.length > MAX_MESSAGES) {
    return { ok: false, message: `消息过多（上限 ${MAX_MESSAGES} 条）` };
  }
  const messages: NormalizedGroupMessage[] = [];
  const raws: unknown[] = [];
  for (const block of blocks) {
    const [first, ...rest] = block.split("\n");
    const { sender, sentAt } = parseSenderLine(first.trim(), now);
    if (!sender) {
      return { ok: false, message: `存在缺少昵称的消息块：「${block.slice(0, 30)}…」` };
    }
    messages.push({ sender, sentAt, text: rest.join("\n").trim(), raw: block });
    raws.push({ kind: "text-block", block });
  }
  return { ok: true, messages, raws };
}

export function parseManualImport(raw: string, now: Date = new Date()): ParseManualImportResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: "导入内容为空" };
  }
  if (raw.length > MAX_RAW_CHARS) {
    return { ok: false, message: "导入内容过大（上限 200KB）" };
  }
  if (trimmed.startsWith("[")) {
    try {
      return parseJsonPath(JSON.parse(trimmed));
    } catch {
      // "["-prefixed but not valid JSON — treat as plain text (e.g. a pasted
      // list that happens to start with a bracket). Pinned by tests.
    }
  }
  return parseTextPath(trimmed, now);
}

export const manualImportSource: GroupMessageSource = {
  id: "manual",
  async fetch(input: ManualImportInput): Promise<NormalizedGroupMessage[]> {
    const r = parseManualImport(input.raw);
    if (!r.ok) throw new Error(r.message);
    return r.messages;
  },
};
