// Which posts may be sent or scheduled — ONE rule for the routes and the editor,
// so a button and its route can never disagree.

import { prisma } from "@/lib/prisma";

/** Statuses a send may start from. */
export const SENDABLE = ["DRAFT", "FAILED", "SCHEDULED"] as const;

/** Why a post in `status` may not be sent / scheduled; null when it may. */
export function sendRefusal(status: string): string | null {
  switch (status) {
    case "PUBLISHED":
      return "该帖子已发布：改内容请用“原地更新到频道”，不要重复发布";
    case "SENDING":
      return "该帖子正在发送中，请稍候";
    default:
      return null; // DRAFT, FAILED (a resend), SCHEDULED (re-scheduling moves the time)
  }
}

/** What the history calls an attempt on a post that was in `status` when it started. */
export function logActionFor(status: string): "PUBLISH" | "RETRY" {
  return status === "FAILED" ? "RETRY" : "PUBLISH";
}

/**
 * Atomically take the post from a sendable status to SENDING, the same claim the
 * cron makes. False when someone else already holds it — the cron at the due
 * minute, a replayed request, a second tab — so a send never happens twice.
 */
export async function claimForSend(id: bigint): Promise<boolean> {
  const { count } = await prisma.post.updateMany({
    where: { id, status: { in: [...SENDABLE] }, deletedAt: null },
    data: { status: "SENDING" },
  });
  return count === 1;
}
