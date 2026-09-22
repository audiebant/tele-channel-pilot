// Write-back (invariant #5): the to-post-adapter is fire-and-forget, so a
// submitted report must learn its Post's terminal result from somewhere.
// planWriteBack is the pure mapping (tested); syncSubmittedReports is the IO
// driver the cron endpoint calls. A report never gets stuck at SUBMITTED.

import type { PostStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type WriteBackAction =
  | { action: "none" } // post still in flight (SCHEDULED / SENDING)
  | { action: "publish" } // → GroupReport PUBLISHED
  | { action: "fail"; message: string }; // → GroupReport FAILED (POST_*)

/** Pure: map a Post's status onto the report's next state. */
export function planWriteBack(post: { status: PostStatus } | null): WriteBackAction {
  if (!post) return { action: "fail", message: "关联帖子不存在（可能已被删除）" };
  switch (post.status) {
    case "PUBLISHED":
      return { action: "publish" };
    case "FAILED":
      return { action: "fail", message: "帖子发布失败（详见帖子日志）" };
    case "DRAFT":
      // The adapter only creates SCHEDULED posts; DRAFT means out-of-band edits.
      return { action: "none" };
    default:
      return { action: "none" }; // SCHEDULED / SENDING — cron hasn't settled yet
  }
}

export interface WriteBackSummary {
  checked: number;
  published: number;
  failed: number;
}

/** IO driver: settle every SUBMITTED report whose Post reached a terminal state. */
export async function syncSubmittedReports(): Promise<WriteBackSummary> {
  const reports = await prisma.groupReport.findMany({
    where: { status: "SUBMITTED", publishPostId: { not: null } },
    take: 100,
    orderBy: { updatedAt: "asc" },
  });

  const summary: WriteBackSummary = { checked: 0, published: 0, failed: 0 };
  for (const report of reports) {
    summary.checked += 1;
    const post = await prisma.post.findUnique({ where: { id: report.publishPostId! } });
    const plan = planWriteBack(post);
    if (plan.action === "none") continue;

    if (plan.action === "publish") {
      await prisma.groupReport.update({
        where: { id: report.id },
        data: { status: "PUBLISHED", errorCode: null, errorMessage: null },
      });
      summary.published += 1;
      continue;
    }

    // Pull the most recent failure log for a readable, traceable message.
    const log = await prisma.postLog.findFirst({
      where: { postId: report.publishPostId!, outcome: "FAILURE" },
      orderBy: { createdAt: "desc" },
      select: { errorMessage: true },
    });
    await prisma.groupReport.update({
      where: { id: report.id },
      data: {
        status: "FAILED",
        errorCode: "POST_FAILED",
        errorMessage: log?.errorMessage ?? plan.message,
      },
    });
    summary.failed += 1;
  }
  return summary;
}
