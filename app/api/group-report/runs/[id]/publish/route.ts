// Human-confirmed submit: one Post INSERT via the to-post-adapter + report
// flip to SUBMITTED, both inside one transaction (pipeline.submitStep — shared
// with the Phase-5 auto driver). The per-minute cron publishes the Post from
// there; this route never talks to Telegram directly.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { submitStep } from "@/lib/group-report/pipeline";

const Body = z.object({ channelId: z.number().int().positive() });

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "需要 channelId" }, { status: 400 });
  }

  const result = await submitStep(id, {
    channelId: parsed.data.channelId,
    authorId: BigInt(user.sub),
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.message, code: result.code },
      {
        status:
          result.code === "NOT_FOUND" || result.code === "CHANNEL_NOT_FOUND"
            ? 404
            : 400,
      },
    );
  }
  return NextResponse.json({ ok: true, postId: result.postId });
}
