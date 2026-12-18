// NormalizedGroupMessage[] → GroupReportContext. Pure — the transcript format
// is part of the analysis prompt contract (analysis-v1).

import { formatInAppZ } from "@/lib/time";
import type { GroupReportContext, NormalizedGroupMessage } from "./types";

/** Messages the analysis reads at most; above this only the newest are kept — and said so. */
export const TRANSCRIPT_MAX = 2000;

const fmtTime = formatInAppZ; // the transcript is dated on the business clock, never the server's

/** Chronological; a message without a time keeps its given order, after the rest. */
function byTime(messages: NormalizedGroupMessage[]): NormalizedGroupMessage[] {
  return messages
    .map((m, i) => ({ m, i, t: m.sentAt?.getTime() ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => a.t - b.t || a.i - b.i)
    .map((x) => x.m);
}

export function buildGroupReportContext(
  sourceId: string,
  messages: NormalizedGroupMessage[],
): GroupReportContext {
  if (messages.length === 0) throw new Error("没有可用于理解的群消息");
  const ordered = byTime(messages);
  const kept = ordered.length > TRANSCRIPT_MAX ? ordered.slice(-TRANSCRIPT_MAX) : ordered;
  const note =
    kept.length < ordered.length ? `（共 ${ordered.length} 条，仅统计最近 ${kept.length} 条）\n` : "";
  const times = ordered.map((m) => m.sentAt).filter((t): t is Date => t !== null);
  const transcript =
    note +
    kept
      .map((m) => `[${m.sentAt ? fmtTime(m.sentAt) : "时间未知"}] ${m.sender}: ${m.text}`)
      .join("\n");
  return {
    sourceId,
    periodStart: times.length > 0 ? times[0] : null,
    periodEnd: times.length > 0 ? times[times.length - 1] : null,
    messageCount: ordered.length,
    // Counted on what the transcript holds: the model must not see a participant it cannot read.
    participantCount: new Set(kept.map((m) => m.sender)).size,
    transcript,
  };
}
