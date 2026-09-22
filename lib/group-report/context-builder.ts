// NormalizedGroupMessage[] → GroupReportContext. Pure — the transcript format
// is part of the analysis prompt contract (analysis-v1).

import type { GroupReportContext, NormalizedGroupMessage } from "./types";

const pad = (n: number): string => String(n).padStart(2, "0");

function fmtTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildGroupReportContext(
  sourceId: string,
  messages: NormalizedGroupMessage[],
): GroupReportContext {
  if (messages.length === 0) throw new Error("没有可用于理解的群消息");
  const times = messages
    .map((m) => m.sentAt)
    .filter((t): t is Date => t !== null)
    .sort((a, b) => a.getTime() - b.getTime());
  const transcript = messages
    .map((m) => `[${m.sentAt ? fmtTime(m.sentAt) : "时间未知"}] ${m.sender}: ${m.text}`)
    .join("\n");
  return {
    sourceId,
    periodStart: times.length > 0 ? times[0] : null,
    periodEnd: times.length > 0 ? times[times.length - 1] : null,
    messageCount: messages.length,
    participantCount: new Set(messages.map((m) => m.sender)).size,
    transcript,
  };
}
