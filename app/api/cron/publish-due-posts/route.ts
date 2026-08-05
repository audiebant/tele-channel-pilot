// Cron worker: claims due scheduled posts (SELECT ... FOR UPDATE SKIP LOCKED),
// flips them to SENDING inside the claim transaction, then sends each outside
// the transaction with >=1s spacing. 429 rate limits defer the post by retry_after
// instead of failing it permanently.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSendToken, getChatId } from "@/lib/telegram/config";
import { publishPost } from "@/lib/telegram/publish";
import { settlePublish } from "@/lib/posts/settle";

const BATCH = 10;
const SPACING_MS = 1000;

export async function POST(req: NextRequest) {
  if (req.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const token = await getSendToken();
  const chatId = await getChatId();
  if (!token || !chatId) return NextResponse.json({ skipped: "not-bound" });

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
  for (const id of claimed) {
    const post = await prisma.post.findUnique({ where: { id } });
    if (!post) continue;

    const outcome = await publishPost({
      contentJson: post.contentJson,
      mediaJson: post.mediaJson,
      buttonsJson: post.buttonsJson,
      chatId,
      token,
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
      await settlePublish(id, outcome);
      if (outcome.ok) published++;
    }

    await new Promise((r) => setTimeout(r, SPACING_MS));
  }

  return NextResponse.json({ claimed: claimed.length, published });
}
