// Persists the result of a publish attempt: flips Post status + writes PostLog.
// Shared by the synchronous publish route, retry, and the cron worker so the
// success/failure bookkeeping is defined in exactly one place.

import { prisma } from "@/lib/prisma";
import type { PublishOutcome } from "@/lib/telegram/publish";

export async function settlePublish(
  id: bigint,
  outcome: PublishOutcome,
  channelId: number | null,
  /** What the history calls the attempt: the retry route says RETRY, the rest PUBLISH. */
  action: "PUBLISH" | "RETRY" = "PUBLISH",
): Promise<void> {
  if (outcome.ok) {
    await prisma.post.update({
      where: { id },
      data: {
        status: "PUBLISHED",
        telegramMessageIds: outcome.messageIds.map(BigInt), // the whole album, or the one message
        publishedAt: new Date(),
      },
    });
    await prisma.postLog.create({
      data: { postId: id, action, outcome: "SUCCESS" },
    });
    return;
  }

  const message = outcome.error?.message ?? "发布失败";
  await prisma.post.update({
    where: { id },
    data: { status: "FAILED", attempts: { increment: 1 } },
  });
  await prisma.postLog.create({
    data: {
      postId: id,
      action,
      outcome: "FAILURE",
      errorMessage: message,
      rawError: outcome.rawError,
    },
  });

  // A bad channel or token invalidates THAT channel binding so the UI flags it.
  if (
    (outcome.error?.kind === "channel" || outcome.error?.kind === "token") &&
    channelId !== null
  ) {
    await prisma.botConfig
      .update({ where: { id: channelId }, data: { verifiedStatus: "INVALID", lastError: message } })
      .catch(() => {});
  }
}
