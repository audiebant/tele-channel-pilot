// to-post-adapter — the ONLY anti-corruption layer between the group-report
// domain and the existing publish pipeline. Its entire job: translate a
// GroupReport + its current image into ONE Post INSERT with status SCHEDULED.
// The per-minute cron then claims it (channelId present, scheduledAt <= now)
// and runs the untouched send/settle chain.
//
// This module must NOT: invoke the Telegram send pipeline in any form, flip
// GroupReport state (the route's transaction does that), or contain AI logic.
// The captionDoc is republished verbatim — re-validated here, never rebuilt
// (what the operator confirmed is what goes out).

import type { Prisma } from "@prisma/client";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";
import { validateCaptionDoc } from "./draft-constraints";
import type { MediaItem } from "./types";

export interface PostCreateData {
  authorId: bigint;
  channelId: number;
  status: "SCHEDULED";
  scheduledAt: Date;
  contentJson: TiptapDoc;
  mediaJson: MediaItem[];
  buttonsJson: null;
}

export type PostCreateResult =
  | { ok: true; data: PostCreateData }
  | { ok: false; message: string };

export function buildPostCreateInput(args: {
  report: { status: string; publishPostId: bigint | null; errorCode: string | null };
  captionDoc: TiptapDoc;
  image: { objectKey: string; mimeType: string } | null;
  channelId: number;
  authorId: bigint;
  now: Date;
}): PostCreateResult {
  // First submit: IMAGE_READY with no existing post. Re-submit: the write-back
  // marked a publish failure (POST_*) — the new INSERT replaces publishPostId.
  const resubmit = args.report.status === "FAILED" && (args.report.errorCode ?? "").startsWith("POST_");
  if (args.report.status !== "IMAGE_READY" && !resubmit) {
    return { ok: false, message: "群报尚未就绪（需要先生成图片）" };
  }
  if (args.report.status === "IMAGE_READY" && args.report.publishPostId !== null) {
    return { ok: false, message: "该群报已转换过帖子，不能重复转换" };
  }
  if (!args.image) {
    return { ok: false, message: "缺少生成图，请先生成图片" };
  }
  if (!Number.isInteger(args.channelId) || args.channelId <= 0) {
    return { ok: false, message: "频道参数不合法" };
  }
  // Defensive re-validation of the persisted doc (cheap; catches drift).
  const caption = validateCaptionDoc(args.captionDoc);
  if (!caption.ok) return { ok: false, message: caption.message };

  return {
    ok: true,
    data: {
      authorId: args.authorId,
      channelId: args.channelId,
      status: "SCHEDULED",
      scheduledAt: args.now,
      contentJson: args.captionDoc,
      mediaJson: [{ key: args.image.objectKey, type: "image" }],
      buttonsJson: null,
    },
  };
}

/** Exactly one Post INSERT, inside the caller's transaction. Returns the id. */
export async function createScheduledPost(
  tx: Prisma.TransactionClient,
  data: PostCreateData,
): Promise<bigint> {
  const post = await tx.post.create({
    data: {
      authorId: data.authorId,
      channelId: data.channelId,
      status: data.status,
      scheduledAt: data.scheduledAt,
      contentJson: data.contentJson as unknown as Prisma.InputJsonValue,
      mediaJson: data.mediaJson as unknown as Prisma.InputJsonValue,
      // buttonsJson omitted: nullable Json column defaults to SQL NULL.
    },
  });
  return post.id;
}
