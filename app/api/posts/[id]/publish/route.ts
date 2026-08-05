// Publish a post immediately: build the send descriptor, fetch media bytes from
// storage, call the thin Telegram client, then write a PostLog and flip status.
// All error classification goes through lib/telegram/errors.ts.

import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth/guards";
import { getSendToken, getChatId } from "@/lib/telegram/config";
import { buildSendDescriptor } from "@/lib/telegram/payload";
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

  const { method, fields, mediaKeys } = built.descriptor;

  let result: TgResponse<TgMessage>;
  try {
    if (method === "sendMessage") {
      result = await tgJson<TgMessage>(token, "sendMessage", fields);
    } else if (method === "sendPhoto") {
      const obj = await getStorage().get(mediaKeys[0]);
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.append(k, v);
      form.append(
        "photo",
        new Blob([obj.body], { type: obj.contentType ?? "image/jpeg" }),
        "photo",
      );
      result = await tgForm<TgMessage>(token, "sendPhoto", form);
    } else {
      return NextResponse.json({ error: "暂不支持的发送方式" }, { status: 400 });
    }
  } catch {
    const f = mapNetworkError();
    await markFailed(id, f.message, "network error");
    return NextResponse.json({ error: f.message }, { status: 502 });
  }

  if (!result.ok) {
    const f = mapTelegramError(result);
    await markFailed(
      id,
      f.message,
      `[${result.error_code}] ${result.description}`,
    );
    if (f.kind === "channel" || f.kind === "token") {
      await prisma.botConfig
        .update({ where: { id: 1 }, data: { verifiedStatus: "INVALID", lastError: f.message } })
        .catch(() => {});
    }
    return NextResponse.json({ error: f.message }, { status: 400 });
  }

  const messageId = result.result.message_id;
  await prisma.post.update({
    where: { id },
    data: {
      status: "PUBLISHED",
      telegramMessageId: messageId,
      publishedAt: new Date(),
    },
  });
  await prisma.postLog.create({
    data: { postId: id, action: "PUBLISH", outcome: "SUCCESS" },
  });

  return NextResponse.json({ ok: true, messageId });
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
