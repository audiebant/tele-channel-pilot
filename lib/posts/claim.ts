// Claim channel posts that already exist on Telegram but have no Post row —
// history from before this panel existed, or posts published by hand.
//
// The Bot API cannot read channel history, so the operator FORWARDS the post to
// the publishing bot; a forward carries forward_origin { chat, message_id } plus
// the full content. We read the bot's inbox with getUpdates and turn each forward
// into a PUBLISHED Post (text -> Tiptap, media -> MinIO) of the channel it came
// from, and open its history with an IMPORT row. The result is indistinguishable
// from a post published here, so edit / retract / template paths carry no
// "imported" branch.
//
// The inbox belongs to the bot, not to a channel: one pass imports the forwards
// of every channel bound to that bot, and is confirmed only when it ended with
// nothing worth retrying. A post that failed for a passing reason (rate limit,
// download, storage) stays in the inbox and the next import retries it; a
// confirmed forward is gone for good — re-forward to import it again, so a row
// deleted locally cannot come back on its own. One pass reads one page of
// updates: reading a second page would confirm the first before it is processed.
//
// getUpdates is only available because the publishing bot has no webhook (the
// group-report bots are separate tokens).

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  tgJson,
  tgDownload,
  type TgChat,
  type TgUser,
  type TgResponse,
} from "@/lib/telegram/client";
import { mapTelegramError, mapNetworkError } from "@/lib/telegram/errors";
import {
  messageToTiptapDoc,
  type TgEntity,
} from "@/lib/telegram/message-to-tiptap";
import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import type { MediaRef } from "@/lib/telegram/payload";
import { getStorage, type MediaStorage } from "@/lib/media/storage-adapter";
import { mintMediaKey } from "@/lib/media/mint-key";
import { decryptToken } from "@/lib/crypto";

/** Bot API getFile downloads at most 20MB. */
const DOWNLOAD_MAX = 20 * 1024 * 1024;
/** getUpdates returns at most 100 updates per call — and that is one pass. */
const PAGE = 100;

const CONTENT_TYPE: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
};

/** This post can never be imported as forwarded — fix the cause and re-forward. */
class Rejected extends Error {}
/** The failure is on the way (rate limit, network, storage): the post stays in the inbox. */
class Retry extends Error {}

/** A channel bound to this bot: a forward from that chat becomes a Post of this binding. */
export interface Binding {
  channelId: number;
  chatId: string; // BotConfig.chatId, as typed at binding time
}

/** The slice of Update / Message that a claim reads (Bot API field names). */
export interface TgInboxUpdate {
  update_id: number;
  message?: TgInboxMessage;
}

export interface TgInboxMessage {
  message_id?: number; // the forward as delivered to the bot
  forward_origin?: {
    type: string;
    date: number;
    chat?: TgChat;
    message_id?: number;
  };
  text?: string;
  entities?: TgEntity[];
  caption?: string;
  caption_entities?: TgEntity[];
  media_group_id?: string;
  photo?: { file_id: string; width: number; height: number; file_size?: number }[];
  video?: { file_id: string; file_size?: number };
}

export interface ClaimableMedia {
  type: MediaRef["type"];
  fileId: string;
  fileSize?: number;
}

export interface ClaimablePost {
  messageIds: number[]; // inside the channel, in order — what editMessageText / deleteMessage target; an album has N
  date: number; // original post date, unix seconds
  text: string;
  entities: TgEntity[];
  media: ClaimableMedia[]; // [] = text-only; 2..10 = album
}

/** messageId is null when the update is not a channel post and so has no channel message id. */
export type Collected =
  | { ok: true; binding: Binding; post: ClaimablePost }
  | { ok: false; messageId: number | null; reason: string };

/** One forwarded message that belongs to a post (an album post has several). */
interface Part {
  messageId: number;
  date: number;
  m: TgInboxMessage;
}

export interface ClaimInput {
  token: string;
  bindings: Binding[]; // every channel bound to this bot; bindings[0] is the one the operator selected
  authorId: bigint;
}

export interface ClaimedPost {
  id: string;
  channelId: number;
  messageId: number;
  title: string;
  /** Something went wrong around the import without touching its result. */
  note?: string;
}

export type ClaimReport =
  | {
      ok: true;
      botUsername: string;
      imported: ClaimedPost[];
      skipped: { messageId: number | null; reason: string }[];
      more: boolean; // the page was full: the inbox may hold further forwards
    }
  | { ok: false; message: string };

/**
 * The selected channel first, then every other channel bound to the same bot
 * token — the inbox belongs to the bot, so a forward from any of them is ours.
 */
export async function bindingsOfBot(
  token: string,
  selected: { id: number; chatId: string },
): Promise<Binding[]> {
  const rows = await prisma.botConfig.findMany({ orderBy: { id: "asc" } });
  const sameBot = (r: { botTokenEnc: Uint8Array }) => {
    try {
      return decryptToken(r.botTokenEnc) === token;
    } catch {
      return false; // a row this key cannot open must not break the channels it can
    }
  };
  const of = (r: { id: number; chatId: string }): Binding => ({ channelId: r.id, chatId: r.chatId });
  return [
    of(selected),
    ...rows.filter((r) => r.id !== selected.id && sameBot(r)).map(of),
  ];
}

/** BotConfig.chatId is whatever the admin typed at binding time: numeric id or @username. */
export function chatMatches(bindingChatId: string, chat: TgChat): boolean {
  if (/^-?\d+$/.test(bindingChatId)) return Number(bindingChatId) === chat.id;
  const username = (chat.username ?? "").toLowerCase();
  return username !== "" && bindingChatId.replace(/^@/, "").toLowerCase() === username;
}

/**
 * Pick the updates that are forwards and merge album parts (they share
 * media_group_id). A channel post lands in the first binding whose chat
 * matches; a forward from a channel this bot does not publish to, or one that
 * is not a channel post at all, is reported, not dropped. Updates that are not
 * forwards (a Start, chatter, a channel post of the bot's own) are ignored.
 */
export function collectForwarded(updates: TgInboxUpdate[], bindings: Binding[]): Collected[] {
  const groups = new Map<string, { binding: Binding | null; parts: Part[] }>();
  const others = new Set<number>(); // forwards that are not channel posts, by delivery id
  for (const u of updates) {
    const m = u.message;
    const origin = m?.forward_origin;
    if (!m || !origin) continue;

    const chat = origin.chat;
    const messageId = origin.message_id;
    if (origin.type !== "channel" || !chat || typeof messageId !== "number") {
      if (typeof m.message_id === "number") others.add(m.message_id);
      continue;
    }

    const binding = bindings.find((b) => chatMatches(b.chatId, chat)) ?? null;
    const group = m.media_group_id ? `album:${m.media_group_id}` : `post:${messageId}`;
    const key = `${binding?.channelId ?? `unbound:${chat.id}`}:${group}`;
    const g = groups.get(key) ?? { binding, parts: [] };
    if (g.parts.some((p) => p.messageId === messageId)) continue; // forwarded twice
    g.parts.push({ messageId, date: origin.date, m });
    groups.set(key, g);
  }

  const collected: Collected[] = [];
  for (const g of groups.values()) {
    g.parts.sort((a, b) => a.messageId - b.messageId);
    collected.push(
      g.binding
        ? toPost(g.binding, g.parts)
        : { ok: false, messageId: g.parts[0].messageId, reason: "来源频道未绑定到这个机器人" },
    );
  }
  // The selected channel first, then its siblings — each in channel order.
  const rank = (c: Collected) => (c.ok ? bindings.indexOf(c.binding) : bindings.length);
  const firstId = (c: Collected) => ("messageId" in c ? c.messageId : c.post.messageIds[0]) ?? 0;
  collected.sort((a, b) => rank(a) - rank(b) || firstId(a) - firstId(b));
  if (others.size > 0) {
    collected.push({ ok: false, messageId: null, reason: `不是频道帖子（只能导入频道里的帖子），共 ${others.size} 条` });
  }
  return collected;
}

function toPost(binding: Binding, parts: Part[]): Collected {
  const first = parts[0];
  const media: ClaimableMedia[] = [];
  for (const { m } of parts) {
    const found = mediaOf(m);
    if (!found.ok) return { ok: false, messageId: first.messageId, reason: found.reason };
    if (found.media) media.push(found.media);
  }
  // An album carries its caption on exactly one of its items.
  const captioned = parts.find((p) => p.m.text !== undefined || p.m.caption !== undefined) ?? first;
  return {
    ok: true,
    binding,
    post: {
      messageIds: parts.map((p) => p.messageId),
      date: first.date,
      text: captioned.m.text ?? captioned.m.caption ?? "",
      entities: captioned.m.entities ?? captioned.m.caption_entities ?? [],
      media,
    },
  };
}

type MediaFound =
  | { ok: true; media?: ClaimableMedia }
  | { ok: false; reason: string };

/** Text posts carry no media; albums are photo/video only; a sticker, file, GIF... is refused. */
function mediaOf(m: TgInboxMessage): MediaFound {
  if (m.photo?.length) {
    const biggest = m.photo.reduce((a, b) => (b.width * b.height > a.width * a.height ? b : a));
    return { ok: true, media: { type: "image", fileId: biggest.file_id, fileSize: biggest.file_size } };
  }
  if (m.video) {
    return { ok: true, media: { type: "video", fileId: m.video.file_id, fileSize: m.video.file_size } };
  }
  if (m.text !== undefined) return { ok: true };
  return { ok: false, reason: "不支持的消息类型（仅支持文字、图片、视频）" };
}

/** Bots with an import in flight: two readers of one inbox would both create rows. */
const importing = new Set<string>();

export async function claimForwardedPosts(input: ClaimInput): Promise<ClaimReport> {
  if (importing.has(input.token)) return { ok: false, message: "这个机器人正在导入中，请等它完成后再试" };
  importing.add(input.token);
  try {
    return await importInbox(input);
  } finally {
    importing.delete(input.token);
  }
}

async function importInbox(input: ClaimInput): Promise<ClaimReport> {
  const { token } = input;

  const me = await tg<TgUser>(token, "getMe");
  if (!("result" in me)) return { ok: false, message: me.message };

  const page = await tg<TgInboxUpdate[]>(token, "getUpdates", { limit: PAGE, timeout: 0 });
  if (!("result" in page)) return { ok: false, message: page.message };

  const imported: ClaimedPost[] = [];
  const skipped: { messageId: number | null; reason: string }[] = [];
  let leftForRetry = false;
  for (const item of collectForwarded(page.result, input.bindings)) {
    if (!item.ok) {
      skipped.push({ messageId: item.messageId, reason: item.reason });
      continue;
    }
    const outcome = await claim(token, input, item.binding, item.post);
    if (outcome.ok) imported.push(outcome.post);
    else {
      skipped.push({ messageId: outcome.messageId, reason: outcome.reason });
      leftForRetry ||= outcome.retry;
    }
  }

  // Confirm the page once nothing in it is worth a second look: everything
  // read is imported, or reported with a reason to act on.
  if (!leftForRetry && page.result.length > 0) {
    await tg<unknown>(token, "getUpdates", {
      offset: newest(page.result) + 1,
      limit: 1,
      timeout: 0,
    });
  }
  return {
    ok: true,
    botUsername: me.result.username ?? "",
    imported,
    skipped,
    more: !leftForRetry && page.result.length === PAGE,
  };
}

/** Highest update id on the page: confirming it confirms everything below it. */
const newest = (updates: TgInboxUpdate[]) => updates.reduce((max, u) => Math.max(max, u.update_id), 0);

async function claim(
  token: string,
  input: ClaimInput,
  binding: Binding,
  post: ClaimablePost,
): Promise<
  | { ok: true; post: ClaimedPost }
  | { ok: false; messageId: number; reason: string; retry: boolean }
> {
  // The first message names the post in every report; a live row holding any of
  // its messages means the post is already here (a re-forward may carry a part).
  const first = post.messageIds[0];
  const existing = await prisma.post.findFirst({
    where: {
      channelId: binding.channelId,
      telegramMessageIds: { hasSome: post.messageIds.map(BigInt) },
      deletedAt: null,
    },
    select: { id: true },
  });
  if (existing) return { ok: false, messageId: first, reason: `已存在，见帖子 #${existing.id}`, retry: false };

  const doc = messageToTiptapDoc(post.text, post.entities);
  const storage = getStorage();
  const stored: string[] = [];
  try {
    const media: MediaRef[] = [];
    for (const m of post.media) media.push(await storeMedia(token, storage, m, stored));

    const created = await prisma.post.create({
      data: {
        authorId: input.authorId,
        channelId: binding.channelId,
        status: "PUBLISHED",
        contentJson: doc as unknown as Prisma.InputJsonValue,
        mediaJson: media as unknown as Prisma.InputJsonValue,
        telegramMessageIds: post.messageIds.map(BigInt),
        publishedAt: new Date(post.date * 1000),
      },
    });
    const history = await writeHistory(created.id, post.messageIds);
    return {
      ok: true,
      post: {
        id: created.id.toString(),
        channelId: binding.channelId,
        messageId: first,
        title: titleOf(doc, post),
        ...(history ? {} : { note: "导入记录没能写进历史，不影响编辑和发布" }),
      },
    };
  } catch (e) {
    await Promise.allSettled(stored.map((key) => storage.delete(key)));
    if (e instanceof Rejected) return { ok: false, messageId: first, reason: e.message, retry: false };
    // A Retry carries a message that is safe to show; anything else (database,
    // storage, a bug) is logged for the operator of the server, not echoed.
    if (!(e instanceof Retry)) {
      console.error(`post import failed: channel binding ${binding.channelId}, message ${first}`, e);
    }
    return {
      ok: false,
      messageId: first,
      reason: `${e instanceof Retry ? e.message : "导入失败"}（稍后再点一次导入会重试）`,
      retry: true,
    };
  }
}

/**
 * Open the post's history with an IMPORT row, so an imported post does not look
 * like one that was published here. Pure bookkeeping: it runs once the post is
 * committed and must never undo it — a row that cannot be written is reported
 * on the post (`note`), the import stands.
 */
async function writeHistory(postId: bigint, messageIds: number[]): Promise<boolean> {
  try {
    await prisma.postLog.create({
      data: {
        postId,
        action: "IMPORT",
        outcome: "SUCCESS",
        errorMessage: `频道消息 ${messageIds.join(", ")}`,
      },
    });
    return true;
  } catch (e) {
    console.error(`post import: IMPORT log not written for post ${postId}`, e);
    return false;
  }
}

async function storeMedia(
  token: string,
  storage: MediaStorage,
  m: ClaimableMedia,
  stored: string[],
): Promise<MediaRef> {
  if (m.fileSize !== undefined && m.fileSize > DOWNLOAD_MAX) {
    throw new Rejected(
      `媒体 ${(m.fileSize / 1024 / 1024).toFixed(1)}MB 超过 Bot API 20MB 下载上限，无法导入`,
    );
  }
  const file = await tg<{ file_path: string }>(token, "getFile", { file_id: m.fileId });
  if (!("result" in file)) throw new Retry(file.message);

  const ext = (file.result.file_path.match(/\.([a-z0-9]+)$/i)?.[1] ?? (m.type === "video" ? "mp4" : "jpg")).toLowerCase();
  const key = mintMediaKey(ext);
  let bytes: Awaited<ReturnType<typeof tgDownload>>;
  try {
    bytes = await tgDownload(token, file.result.file_path);
  } catch {
    throw new Retry("从 Telegram 下载媒体失败");
  }
  await storage.put(key, Buffer.from(bytes.body), CONTENT_TYPE[ext] ?? bytes.contentType ?? "application/octet-stream");
  stored.push(key);
  return { key, type: m.type };
}

/** First non-empty line, for the result list; falls back to the media kind. */
function titleOf(doc: TiptapDoc, post: ClaimablePost): string {
  const line = tiptapToPlainText(doc).split("\n").find((l) => l.trim())?.trim();
  if (!line) {
    if (post.media.length > 1) return "相册";
    return post.media[0]?.type === "video" ? "视频" : "图片";
  }
  const chars = Array.from(line);
  return chars.length > 40 ? chars.slice(0, 40).join("") + "…" : line;
}

/** One Telegram call, collapsing transport and API errors into a single message. */
async function tg<T>(
  token: string,
  method: string,
  params: Record<string, unknown> = {},
): Promise<{ result: T } | { message: string }> {
  let res: TgResponse<T>;
  try {
    res = await tgJson<T>(token, method, params);
  } catch {
    return { message: mapNetworkError().message };
  }
  return res.ok ? { result: res.result } : { message: mapTelegramError(res).message };
}
