// In-place edit of an already-published Telegram message (message_id unchanged,
// no delete/repost). editMessageText for text-only, editMessageMedia for a
// single photo/video. Albums and text<->media type swaps are not supported
// (Telegram can't change a message's type via edit) — those return an error so
// the user retracts + republishes.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { decryptToken } from "@/lib/crypto";
import { tgJson, tgForm, type TgResponse } from "@/lib/telegram/client";
import { mapTelegramError } from "@/lib/telegram/errors";
import { getStorage } from "@/lib/media/storage-adapter";
import {
  tiptapToHtml,
  tiptapToPlainText,
  type TiptapDoc,
} from "@/lib/telegram/html-serializer";
import type { MediaRef, ButtonDef } from "@/lib/telegram/payload";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await prisma.post.findUnique({ where: { id }, include: { channel: true } });
  if (!post || post.deletedAt) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  if (post.status !== "PUBLISHED" || !post.telegramMessageId || !post.channel) {
    return NextResponse.json(
      { error: "仅已发布且带消息 id 的内容可原地修改" },
      { status: 400 },
    );
  }

  const token = decryptToken(post.channel.botTokenEnc);
  const chatId = post.channel.chatId;
  const messageId = Number(post.telegramMessageId);
  const doc = post.contentJson as unknown as TiptapDoc;
  const html = tiptapToHtml(doc);
  const hasText = tiptapToPlainText(doc).length > 0;
  const media = (post.mediaJson as unknown as MediaRef[]) ?? [];
  const buttons = (post.buttonsJson ?? null) as unknown as ButtonDef[][] | null;
  const replyMarkup =
    buttons && buttons.length > 0
      ? JSON.stringify({ inline_keyboard: buttons })
      : undefined;

  // Albums can't be edited in place (we only store the first message_id).
  if (media.length > 1) {
    return NextResponse.json(
      { error: "相册暂不支持原地修改，请撤回后重新发布" },
      { status: 400 },
    );
  }

  let result: TgResponse<unknown>;
  try {
    if (media.length === 0) {
      result = await tgJson<unknown>(token, "editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text: html,
        parse_mode: "HTML",
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    } else {
      const obj = await getStorage().get(media[0].key);
      const inputMedia: Record<string, unknown> = {
        type: media[0].type === "video" ? "video" : "photo",
        media: "attach://f0",
        parse_mode: "HTML",
      };
      if (hasText) inputMedia.caption = html;

      const form = new FormData();
      form.append("chat_id", chatId);
      form.append("message_id", String(messageId));
      form.append("media", JSON.stringify(inputMedia));
      form.append(
        "f0",
        new Blob([obj.body], { type: obj.contentType ?? "image/jpeg" }),
        "f0",
      );
      if (replyMarkup) form.append("reply_markup", replyMarkup);
      result = await tgForm<unknown>(token, "editMessageMedia", form);
    }
  } catch {
    return NextResponse.json({ error: "网络异常，无法连接 Telegram" }, { status: 502 });
  }

  if (!result.ok) {
    const desc = (result.description ?? "").toLowerCase();
    const message = desc.includes("not modified")
      ? "内容无变化，未做修改"
      : mapTelegramError(result).message;
    await prisma.postLog.create({
      data: {
        postId: id,
        action: "EDIT",
        outcome: "FAILURE",
        errorMessage: message,
        rawError: `[${result.error_code}] ${result.description}`,
      },
    });
    return NextResponse.json({ error: message }, { status: 400 });
  }

  await prisma.postLog.create({
    data: { postId: id, action: "EDIT", outcome: "SUCCESS" },
  });
  return NextResponse.json({ ok: true });
}
