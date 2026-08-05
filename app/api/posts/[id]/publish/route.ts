// Publish a post immediately: validate via buildSendDescriptor, fetch media
// bytes from storage, call the thin Telegram client, then write a PostLog and
// flip status. All error classification goes through lib/telegram/errors.ts.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { getSendToken, getChatId } from "@/lib/telegram/config";
import { buildSendDescriptor, type SendDescriptor } from "@/lib/telegram/payload";
import {
  tgJson,
  tgForm,
  type TgMessage,
  type TgResponse,
} from "@/lib/telegram/client";
import { mapTelegramError, mapNetworkError } from "@/lib/telegram/errors";
import { getStorage } from "@/lib/media/storage-adapter";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";
import type { MediaRef, ButtonDef } from "@/lib/telegram/payload";

export async function POST(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await requireUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const id = BigInt((await ctx.params).id);

  const post = await prisma.post.findUnique({ where: { id } });
  if (!post || post.deletedAt) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const token = await getSendToken();
  const chatId = await getChatId();
  if (!token || !chatId) {
    return NextResponse.json(
      { error: "尚未绑定 Bot 与频道，请先在 /settings/bot 配置。" },
      { status: 400 },
    );
  }

  const built = buildSendDescriptor({
    doc: post.contentJson as unknown as TiptapDoc,
    media: post.mediaJson as unknown as MediaRef[],
    buttons: (post.buttonsJson ?? null) as unknown as ButtonDef[][] | null,
    chatId,
  });
  if (!built.ok) {
    return NextResponse.json({ error: built.message }, { status: 400 });
  }

  let result: TgResponse<TgMessage>;
  try {
    result = await executeSend(token, built.descriptor);
  } catch {
    const f = mapNetworkError();
    await markFailed(id, f.message, "network error");
    return NextResponse.json({ error: f.message }, { status: 502 });
  }

  if (!result.ok) {
    const f = mapTelegramError(result);
    await markFailed(id, f.message, `[${result.error_code}] ${result.description}`);
    if (f.kind === "channel" || f.kind === "token") {
      await prisma.botConfig
        .update({ where: { id: 1 }, data: { verifiedStatus: "INVALID", lastError: f.message } })
        .catch(() => {});
    }
    return NextResponse.json({ error: f.message }, { status: 400 });
  }

  // sendMediaGroup returns an array of messages; the first message_id is the handle.
  const messageId = Array.isArray(result.result)
    ? result.result[0]?.message_id
    : result.result.message_id;

  await prisma.post.update({
    where: { id },
    data: {
      status: "PUBLISHED",
      telegramMessageId: messageId ?? null,
      publishedAt: new Date(),
    },
  });
  await prisma.postLog.create({
    data: { postId: id, action: "PUBLISH", outcome: "SUCCESS" },
  });

  return NextResponse.json({ ok: true, messageId: messageId ?? null });
}

/** Build + dispatch the actual Telegram request for a descriptor. */
async function executeSend(
  token: string,
  d: SendDescriptor,
): Promise<TgResponse<TgMessage>> {
  if (d.method === "sendMessage") {
    return tgJson<TgMessage>(token, "sendMessage", {
      chat_id: d.chatId,
      text: d.html,
      parse_mode: "HTML",
      ...(d.replyMarkup ? { reply_markup: d.replyMarkup } : {}),
    });
  }

  // All media methods are multipart.
  const form = new FormData();
  form.append("chat_id", d.chatId);
  form.append("parse_mode", "HTML");
  if (d.hasText) form.append("caption", d.html);
  if (d.replyMarkup) form.append("reply_markup", d.replyMarkup);

  if (d.method === "sendPhoto" || d.method === "sendVideo") {
    const isVideo = d.method === "sendVideo";
    const obj = await getStorage().get(d.media[0].key);
    form.append(
      isVideo ? "video" : "photo",
      new Blob([obj.body], { type: obj.contentType ?? (isVideo ? "video/mp4" : "image/jpeg") }),
      isVideo ? "video" : "photo",
    );
    return tgForm<TgMessage>(token, d.method, form);
  }

  // sendMediaGroup: attach each file, reference via attach://<name>, caption on first.
  const storage = getStorage();
  const items = await Promise.all(
    d.media.map(async (m, i) => {
      const fieldName = `f${i}`;
      const obj = await storage.get(m.key);
      form.append(
        fieldName,
        new Blob([obj.body], { type: obj.contentType ?? "image/jpeg" }),
        fieldName,
      );
      return {
        type: m.type === "video" ? "video" : "photo",
        media: `attach://${fieldName}`,
        parse_mode: "HTML",
        ...(i === 0 && d.hasText ? { caption: d.html } : {}),
      };
    }),
  );
  form.append("media", JSON.stringify(items));
  return tgForm<TgMessage>(token, "sendMediaGroup", form);
}

async function markFailed(id: bigint, message: string, raw: string) {
  await prisma.post.update({
    where: { id },
    data: { status: "FAILED", attempts: { increment: 1 } },
  });
  await prisma.postLog.create({
    data: {
      postId: id,
      action: "PUBLISH",
      outcome: "FAILURE",
      errorMessage: message,
      rawError: raw,
    },
  });
}
