// SourceConfig per-id ops: update (enable toggle, auto-report settings) /
// delete (unregisters the bot's webhook first, best-effort). GroupMessage rows
// are NOT touched — history survives deletion.

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/guards";
import { callSourceBot, decryptSourceToken } from "@/lib/group-report/source-bot";

const Body = z.object({
  enabled: z.boolean().optional(),
  autoEnabled: z.boolean().optional(),
  autoPublish: z.boolean().optional(),
  generateAt: z
    .string()
    .regex(/^(\d{1,2}):(\d{2})$/, "时间格式为 HH:MM")
    .nullish(),
  publishChannelId: z.number().int().positive().nullish(),
});

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = BigInt((await ctx.params).id);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: `参数错误：${issue.path.join(".")} ${issue.message}` },
      { status: 400 },
    );
  }

  const row = await prisma.sourceConfig
    .updateMany({ where: { id }, data: parsed.data })
    .catch(() => null);
  if (!row || row.count === 0) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = BigInt((await ctx.params).id);

  // Unregister the webhook first, with this source's own token — otherwise
  // Telegram keeps posting to a route that no longer knows the secret.
  // Best-effort: whatever Telegram answers, the row goes; the answer is reported.
  const cfg = await prisma.sourceConfig.findUnique({ where: { id } });
  if (!cfg) return NextResponse.json({ error: "not found" }, { status: 404 });
  let webhook: "deleted" | "failed" = "failed";
  let webhookError: string | undefined;
  const token = decryptSourceToken(cfg.botTokenEnc);
  if (token) {
    const call = await callSourceBot(token, "deleteWebhook");
    if (call.ok) webhook = "deleted";
    else webhookError = call.error;
  } else {
    webhookError = "凭据解密失败";
  }

  const row = await prisma.sourceConfig.delete({ where: { id } }).catch(() => null);
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true, webhook, webhookError });
}
