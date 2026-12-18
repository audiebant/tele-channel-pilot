// Telegram webhook for TelegramBotSource (Phase 4). PUBLIC endpoint — no
// session; it authenticates itself: the X-Telegram-Bot-Api-Secret-Token header
// must equal the SourceConfig row's secretToken (set as secret_token during
// setWebhook). Missing config and wrong secret answer identically (401) so the
// path can't be probed for valid ids.
//
// Contract with Telegram: always 200 for permanent conditions (disabled
// source, filtered chat, ignorable update, duplicate delivery) — a non-2xx
// makes Telegram retry forever. Only transient failures (storage) yield 5xx,
// where a Telegram retry is exactly what we want.

import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeTelegramUpdate } from "@/lib/group-report/sources/normalize";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const id = BigInt((await ctx.params).id);
  const cfg = await prisma.sourceConfig.findUnique({ where: { id } });
  const secret = req.headers.get("x-telegram-bot-api-secret-token");
  if (!cfg || secret !== cfg.secretToken) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!cfg.enabled) {
    return NextResponse.json({ ok: true, dropped: "disabled" });
  }

  const update = await req.json().catch(() => null);
  const norm = normalizeTelegramUpdate(update);
  if (!norm) {
    return NextResponse.json({ ok: true, ignored: true });
  }
  // Optional chat filter: chatId set on the config restricts to one group.
  if (cfg.chatId && cfg.chatId !== norm.chatId) {
    return NextResponse.json({ ok: true, dropped: "chat-filter" });
  }

  try {
    await prisma.groupMessage.create({
      data: {
        source: cfg.source,
        sourceConfigId: cfg.id,
        externalId: norm.message.externalId,
        chatId: norm.chatId,
        sender: norm.message.sender,
        sentAt: norm.message.sentAt,
        text: norm.message.text,
        raw: update as Prisma.InputJsonValue,
      },
    });
    await prisma.sourceConfig.update({
      where: { id },
      data: {
        lastError: null,
        ...(norm.chatTitle && !cfg.groupTitle ? { groupTitle: norm.chatTitle } : {}),
      },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    // Unique violation on (sourceConfigId, externalId) = duplicate delivery → 200.
    const code = (e as { code?: string }).code;
    if (code === "P2002") {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    const message = e instanceof Error ? e.message : String(e);
    await prisma.sourceConfig
      .update({ where: { id }, data: { lastError: message } })
      .catch(() => {});
    return NextResponse.json({ error: "storage failed" }, { status: 500 });
  }
}
