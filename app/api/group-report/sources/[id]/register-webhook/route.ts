// Register this source's webhook with Telegram (setWebhook). The bot token
// stays server-side — decrypted only for this call. Telegram requires a public
// HTTPS URL, so this only succeeds from a deployed environment (or a tunnel);
// the resulting error is surfaced into lastError either way.
// Note: this is an administration call on the Bot API, deliberately NOT routed
// through the send pipeline — the group-report domain never touches it.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth/guards";
import { callSourceBot, decryptSourceToken } from "@/lib/group-report/source-bot";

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

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "");
  if (!appUrl || !appUrl.startsWith("https://")) {
    return NextResponse.json(
      { error: "webhook 需要公网 HTTPS 地址：请在部署环境配置 NEXT_PUBLIC_APP_URL" },
      { status: 400 },
    );
  }

  const token = decryptSourceToken(cfg.botTokenEnc);
  if (!token) {
    return NextResponse.json({ error: "凭据解密失败，请重新创建来源" }, { status: 500 });
  }

  const webhookUrl = `${appUrl}/api/group-report/webhook/${id}`;
  const call = await callSourceBot(token, "setWebhook", {
    url: webhookUrl,
    secret_token: cfg.secretToken,
    allowed_updates: ["message", "edited_message"],
  });
  if (!call.ok) {
    await prisma.sourceConfig.update({ where: { id }, data: { lastError: call.error } });
    return NextResponse.json({ error: `注册失败：${call.error}` }, { status: 502 });
  }

  await prisma.sourceConfig.update({
    where: { id },
    data: { registeredAt: new Date(), lastError: null },
  });
  return NextResponse.json({ ok: true, webhookUrl });
}
