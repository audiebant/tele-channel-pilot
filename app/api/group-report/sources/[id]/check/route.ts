// Connection check for one source: what Telegram says about this bot's webhook
// (getWebhookInfo — set or not, pending updates, last delivery error) next to
// what the pool says about it (source-health). Read-only; admin-only.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/guards";
import { callSourceBot, decryptSourceToken, type WebhookInfo } from "@/lib/group-report/source-bot";
import { collectionHint, poolHealth } from "@/lib/group-report/source-health";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const id = BigInt((await ctx.params).id);

  const cfg = await prisma.sourceConfig.findUnique({ where: { id } });
  if (!cfg) return NextResponse.json({ error: "not found" }, { status: 404 });

  const token = decryptSourceToken(cfg.botTokenEnc);
  if (!token) {
    return NextResponse.json({ error: "凭据解密失败，请重新创建来源" }, { status: 500 });
  }

  const [webhook, pool] = await Promise.all([
    callSourceBot<WebhookInfo>(token, "getWebhookInfo"),
    poolHealth(id),
  ]);
  return NextResponse.json({
    webhook: webhook.ok ? { ok: true, ...webhook.result } : { ok: false, error: webhook.error },
    pool,
    hint: collectionHint({ registeredAt: cfg.registeredAt, pool }),
  });
}
