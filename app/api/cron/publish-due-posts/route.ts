// Cron worker: claims due scheduled posts (SELECT ... FOR UPDATE SKIP LOCKED),
// flips them to SENDING inside the claim transaction, then sends each (to its
// own channel) outside the transaction with >=1s spacing. 429 rate limits defer
// the post by retry_after instead of failing it permanently.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { publishPost } from "@/lib/telegram/publish";
import { settlePublish } from "@/lib/posts/settle";
import { decryptToken } from "@/lib/crypto";

const BATCH = 10;
const SPACING_MS = 1000;

export async function POST(req: NextRequest) {
  if (req.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  // Claim: atomic select-and-mark so concurrent workers / overlapping runs
  // never double-send the same post.
  const claimed = await prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ id: bigint }[]>`
      SELECT id FROM "Post"
      WHERE status = 'SCHEDULED'
        AND "scheduledAt" <= NOW()
        AND "deletedAt" IS NULL
      ORDER BY "scheduledAt" ASC
      LIMIT ${BATCH}
      FOR UPDATE SKIP LOCKED`;
    const ids = rows.map((r) => r.id);
    if (ids.length > 0) {
      await tx.post.updateMany({
        where: { id: { in: ids } },
        data: { status: "SENDING" },
      });
    }
    return ids;
  });

  if (claimed.length === 0) return NextResponse.json({ claimed: 0, published: 0 });

  let published = 0;
  let noChannel = 0;
  for (const id of claimed) {
    const post = await prisma.post.findUnique({ where: { id }, include: { channel: true } });
    if (!post) continue;

    if (!post.channel) {
      await prisma.post.update({ where: { id }, data: { status: "FAILED" } });
      await prisma.postLog.create({
        data: { postId: id, action: "PUBLISH", outcome: "FAILURE", errorMessage: "未选择目标频道" },
      });
      noChannel++;
      continue;
    }

    const outcome = await publishPost({
      contentJson: post.contentJson,
      mediaJson: post.mediaJson,
      buttonsJson: post.buttonsJson,
      chatId: post.channel.chatId,
      token: decryptToken(post.channel.botTokenEnc),
    });

    if (!outcome.ok && outcome.error?.kind === "rate") {
      // Defer by retry_after so we don't hammer Telegram; stays SCHEDULED for the next tick.
      const retryAfter = outcome.error.retryAfter ?? 30;
      await prisma.post.update({
        where: { id },
        data: { status: "SCHEDULED", scheduledAt: new Date(Date.now() + retryAfter * 1000) },
      });
      await prisma.postLog.create({
        data: {
          postId: id,
          action: "PUBLISH",
          outcome: "FAILURE",
          errorMessage: outcome.error.message,
          rawError: outcome.rawError,
        },
      });
    } else {
      await settlePublish(id, outcome, post.channelId);
      if (outcome.ok) published++;
    }

    await new Promise((r) => setTimeout(r, SPACING_MS));
  }

  return NextResponse.json({ claimed: claimed.length, published, noChannel });
}
