// Claim channel posts that already exist on Telegram but have no Post row
// (history from before this panel, or posts published by hand). The operator
// forwards the post to the publishing bot, then calls this with a channel
// binding; lib/posts/claim.ts reads that bot's inbox for every channel bound
// to it. The claimed post is a normal PUBLISHED post: edit it at
// /posts/[id]/edit and push with "原地更新".

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { decryptToken } from "@/lib/crypto";
import { claimForwardedPosts, bindingsOfBot } from "@/lib/posts/claim";

const Body = z.object({ channelId: z.number().int() });

export async function POST(req: NextRequest) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "参数错误：需要 channelId" }, { status: 400 });
  }

  const channel = await prisma.botConfig.findUnique({ where: { id: parsed.data.channelId } });
  if (!channel) return NextResponse.json({ error: "频道不存在" }, { status: 404 });

  let report;
  try {
    const token = decryptToken(channel.botTokenEnc);
    report = await claimForwardedPosts({
      token,
      bindings: await bindingsOfBot(token, channel),
      authorId: BigInt(user.sub),
    });
  } catch (e) {
    // The inbox is only confirmed after every row is written, so what was not
    // imported is still there — a second click picks it up.
    console.error("post import aborted", e);
    return NextResponse.json(
      { error: "导入中断，未处理的转发不会丢失，请稍后重试" },
      { status: 500 },
    );
  }
  if (!report.ok) return NextResponse.json({ error: report.message }, { status: 400 });
  return NextResponse.json(report);
}
