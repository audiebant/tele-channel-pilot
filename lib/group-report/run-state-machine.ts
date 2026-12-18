// GroupReport state machine — pure transition guards. The machine (design.md §1
// + SUBMITTED):
//
//   IMPORTED → ANALYZING → DRAFT_READY → GENERATING_IMAGE → IMAGE_READY
//                                                        → SUBMITTED (Post inserted,
//                                     Phase 2 write-back → PUBLISHED / FAILED)
//   (any AI step may land in FAILED; FAILED retries the step it failed at)
//
// Routes persist the state flips; this module only answers "may we do X now?".
// In-flight states (ANALYZING / GENERATING_IMAGE) become re-enterable after
// STALE_MS so a crashed AI call can't wedge the run forever (Phase 1 has no
// cron cleanup; the operator simply clicks again).

import type { GroupReportStatus } from "@prisma/client";

export const STALE_MS = 5 * 60 * 1000;

export interface ReportState {
  status: GroupReportStatus;
  publishPostId: bigint | null;
  errorCode: string | null;
  updatedAt: Date;
}

export type GuardResult = { ok: true } | { ok: false; message: string };

const no = (what: string): GuardResult => ({ ok: false, message: `当前状态（${what}）不允许该操作` });

function stale(updatedAt: Date, now: number): boolean {
  return now - updatedAt.getTime() > STALE_MS;
}

/** True when the failure belongs to the submit step (write-back sets POST_*). */
export function isPublishFailure(r: Pick<ReportState, "errorCode">): boolean {
  return (r.errorCode ?? "").startsWith("POST_");
}

export function canAnalyze(r: ReportState, now: number = Date.now()): GuardResult {
  if (r.status === "IMPORTED" || (r.status === "FAILED" && !isPublishFailure(r))) return { ok: true };
  if (r.status === "ANALYZING" && stale(r.updatedAt, now)) return { ok: true };
  return no(r.status);
}

export function canGenerateImage(r: ReportState, now: number = Date.now()): GuardResult {
  if (r.status === "DRAFT_READY" || r.status === "IMAGE_READY") return { ok: true };
  if (r.status === "FAILED" && !isPublishFailure(r)) return { ok: true };
  if (r.status === "GENERATING_IMAGE" && stale(r.updatedAt, now)) return { ok: true };
  return no(r.status);
}

export function canPublish(r: ReportState): GuardResult {
  if (r.status === "IMAGE_READY") {
    if (r.publishPostId !== null) return { ok: false, message: "该群报已转换过帖子" };
    return { ok: true };
  }
  // Re-submit after a publish failure: the write-back marked it POST_* —
  // a fresh Post INSERT replaces publishPostId (the old Post stays FAILED).
  if (r.status === "FAILED" && isPublishFailure(r)) return { ok: true };
  return no(r.status);
}

/**
 * The caption is editable exactly while it is still ours to change: once a
 * live Post carries it (SUBMITTED / PUBLISHED) the Post is what gets edited.
 * A publish failure (POST_*) may be re-submitted, so its caption may change.
 */
export function canEditCaption(r: ReportState): GuardResult {
  if (r.status === "DRAFT_READY" || r.status === "IMAGE_READY") return { ok: true };
  if (r.status === "FAILED" && isPublishFailure(r)) return { ok: true };
  return no(r.status);
}
