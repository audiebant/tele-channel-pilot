// Corpus cleaning: whether a message takes part in the summary. Pure — no I/O,
// rules are constants (the ad list can be replaced through REPORT_NOISE_KEYWORDS,
// comma-separated). Applied when the transcript is BUILT, never when a message
// is stored: the pool is the record, the rules will be tuned, and nothing in
// the pool is rewritten or deleted. What was left out is recorded on the
// report (GroupReport.excludedJson) so the audit follows the rules that ran.

import type { NormalizedGroupMessage } from "./types";

export type ExcludeReason = "link_only" | "ad" | "meaningless";

const DEFAULT_NOISE_KEYWORDS = [
  "加群",
  "进群",
  "推广",
  "兼职",
  "刷单",
  "刷票",
  "低价代理",
  "代开发票",
  "扫码",
  "点击链接",
  "免费领取",
  "红包领取",
];

/** Ad wording; REPORT_NOISE_KEYWORDS (comma-separated) replaces the default list. */
export const NOISE_KEYWORDS: readonly string[] = readNoiseKeywords();
function readNoiseKeywords(): string[] {
  const raw = process.env.REPORT_NOISE_KEYWORDS?.trim();
  return (raw || DEFAULT_NOISE_KEYWORDS.join(","))
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const LINK = /(?:https?:\/\/|t\.me\/|www\.)\S+/gi;
const MENTION = /@\w+/g;
/** Everything that carries no wording: whitespace, punctuation, symbols, emoji. */
const DECORATION = /[\s\p{P}\p{S}]/gu;

/** Pure: why this message stays out of the summary, or null when it takes part. */
export function excludeReason(msg: { text: string }): ExcludeReason | null {
  const wording = msg.text.replace(LINK, "").replace(MENTION, "").replace(DECORATION, "");
  if (wording.length > 0) {
    return NOISE_KEYWORDS.some((k) => msg.text.includes(k)) ? "ad" : null;
  }
  // Nothing but decoration is left: a link or a mention names the better reason.
  // (match, not test: a global regex's test() is stateful.)
  return msg.text.match(LINK) || msg.text.match(MENTION) ? "link_only" : "meaningless";
}

export interface ExcludedMessage {
  id: string;
  reason: ExcludeReason;
}

/** Pure: the messages that take part, and a record of the ones that do not. */
export function splitNoise<T extends NormalizedGroupMessage & { dbId: string }>(
  messages: T[],
): { kept: T[]; excluded: ExcludedMessage[] } {
  const kept: T[] = [];
  const excluded: ExcludedMessage[] = [];
  for (const m of messages) {
    const reason = excludeReason(m);
    if (reason === null) kept.push(m);
    else excluded.push({ id: m.dbId, reason });
  }
  return { kept, excluded };
}

export const EXCLUDE_REASON_LABEL: Record<ExcludeReason, string> = {
  link_only: "只有链接 / 提及",
  ad: "广告",
  meaningless: "无意义内容",
};
