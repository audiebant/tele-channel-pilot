// In-place edit of an already-published post: the message ids stay, nothing is
// deleted or re-sent. editMessageText for a text post; editMessageMedia for a
// photo, a video, and each message of an album (the caption on the first).
// Telegram can neither change a message's type nor add or remove messages, so a
// post whose media no longer matches the messages it occupies is refused —
// retract + republish.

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
  if (post.status !== "PUBLISHED" || post.telegramMessageIds.length === 0 || !post.channel) {
    return NextResponse.json(
      { error: "仅已发布且带消息 id 的内容可原地修改" },
      { status: 400 },
    );
  }
  const messageIds = post.telegramMessageIds.map(Number);

  const token = decryptToken(post.channel.botTokenEnc);
  const chatId = post.channel.chatId;
  const doc = post.contentJson as unknown as TiptapDoc;
  const html = tiptapToHtml(doc);
  const hasText = tiptapToPlainText(doc).length > 0;
  const media = (post.mediaJson as unknown as MediaRef[]) ?? [];
  const buttons = (post.buttonsJson ?? null) as unknown as ButtonDef[][] | null;
  // An album is sent with sendMediaGroup, which takes no keyboard — so an album has none to keep.
  const replyMarkup =
    messageIds.length === 1 && buttons && buttons.length > 0
      ? JSON.stringify({ inline_keyboard: buttons })
      : undefined;

  // One media per message, in the order they were sent.
  if (media.length !== messageIds.length) {
    return NextResponse.json(
      {
        error: `频道上有 ${messageIds.length} 条消息，这里是 ${media.length} 个媒体：原地修改不能增减消息，请撤回后重新发布`,
      },
      { status: 400 },
    );
  }

  let unchanged = 0; // messages Telegram answered "not modified"
  let failure: { message: string; rawError?: string; done: number; status: number } | null = null;
  for (const [i, messageId] of messageIds.entries()) {
    let result: TgResponse<unknown>;
    try {
      result =
        media.length === 0
          ? await tgJson<unknown>(token, "editMessageText", {
              chat_id: chatId,
              message_id: messageId,
              text: html,
              parse_mode: "HTML",
              ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
            })
          : // The caption lives on the first message; the rest get an explicit empty one,
            // which clears any they carried (an imported album may have it elsewhere).
            await editMedia(
              token,
              chatId,
              messageId,
              media[i],
              i === 0 && hasText ? html : "",
              replyMarkup,
            );
    } catch {
      failure = { message: "网络异常，无法连接 Telegram", done: i, status: 502 };
      break;
    }
    if (result.ok) continue;
    if ((result.description ?? "").toLowerCase().includes("not modified")) {
      unchanged++;
      continue;
    }
    failure = {
      message: mapTelegramError(result).message,
      rawError: `[${result.error_code}] ${result.description}`,
      done: i,
      status: 400,
    };
    break;
  }

  if (failure || unchanged === messageIds.length) {
    const message = failure
      ? `第 ${failure.done + 1} 条消息更新失败：${failure.message}` +
        (failure.done > 0 ? `（前 ${failure.done} 条已更新）` : "")
      : "内容无变化，未做修改";
    await prisma.postLog.create({
      data: {
        postId: id,
        action: "EDIT",
        outcome: "FAILURE",
        errorMessage: message,
        rawError: failure?.rawError,
      },
    });
    return NextResponse.json({ error: message }, { status: failure?.status ?? 400 });
  }

  await prisma.postLog.create({
    data: { postId: id, action: "EDIT", outcome: "SUCCESS" },
  });
  return NextResponse.json({ ok: true });
}

/** editMessageMedia with the file attached: a different picture has to be uploaded, not referenced. */
async function editMedia(
  token: string,
  chatId: string,
  messageId: number,
  m: MediaRef,
  caption: string,
  replyMarkup: string | undefined,
): Promise<TgResponse<unknown>> {
  const obj = await getStorage().get(m.key);
  const isVideo = m.type === "video";
  const form = new FormData();
  form.append("chat_id", chatId);
  form.append("message_id", String(messageId));
  form.append(
    "media",
    JSON.stringify({
      type: isVideo ? "video" : "photo",
      media: "attach://f0",
      parse_mode: "HTML",
      caption,
    }),
  );
  form.append(
    "f0",
    new Blob([obj.body], { type: obj.contentType ?? (isVideo ? "video/mp4" : "image/jpeg") }),
    "f0",
  );
  if (replyMarkup) form.append("reply_markup", replyMarkup);
  return tgForm<unknown>(token, "editMessageMedia", form);
}
