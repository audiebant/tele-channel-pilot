// Collection health for one SourceConfig — what the pool says about its bot.
// Privacy mode (Telegram FAQ): a bot in a group then only receives commands,
// replies to its own messages and @mentions. A pool that holds messages but no
// ordinary ones is that fingerprint, and the operator needs to hear it.

import { prisma } from "@/lib/prisma";

/** The newest this many rows decide the fingerprint; the total is counted over everything. */
export const HEALTH_WINDOW = 200;
/** A webhook younger than this has not had a fair chance to hear the group. */
export const SETTLE_MS = 60 * 60 * 1000;

export type MessageClass = "command" | "reply-to-bot" | "mention" | "ordinary";

interface RawEntity {
  type?: string;
}
interface RawMessage {
  reply_to_message?: { from?: { is_bot?: boolean } };
  entities?: RawEntity[];
}

/** Pure. `raw` is the webhook update the row was stored from. */
export function classifyMessage(row: { text: string; raw: unknown }): MessageClass {
  if (row.text.startsWith("/")) return "command";
  const update = row.raw as { message?: RawMessage; edited_message?: RawMessage } | null;
  const msg = update?.message ?? update?.edited_message;
  if (msg?.reply_to_message?.from?.is_bot === true) return "reply-to-bot";
  if (msg?.entities?.some((e) => e.type === "mention" || e.type === "text_mention")) return "mention";
  return "ordinary";
}

export interface PoolHealth {
  /** Rows this bot stored, ever. */
  total: number;
  /** How many of the newest rows were classified… */
  windowSize: number;
  /** …and how many of those are ordinary messages. */
  ordinary: number;
  /** When the newest row landed (receipt time). */
  lastReceivedAt: Date | null;
}

export async function poolHealth(sourceConfigId: bigint): Promise<PoolHealth> {
  const [total, newest] = await Promise.all([
    prisma.groupMessage.count({ where: { sourceConfigId } }),
    prisma.groupMessage.findMany({
      where: { sourceConfigId },
      orderBy: { id: "desc" },
      take: HEALTH_WINDOW,
      select: { text: true, raw: true, createdAt: true },
    }),
  ]);
  return {
    total,
    windowSize: newest.length,
    ordinary: newest.filter((r) => classifyMessage(r) === "ordinary").length,
    lastReceivedAt: newest[0]?.createdAt ?? null,
  };
}

/** silent = registered long enough, not one message; privacy = messages, but only the kinds a hidden bot hears. */
export type CollectionHint = "silent" | "privacy";

/** Pure: null while the webhook is too young to judge, or when the pool looks healthy. */
export function collectionHint(
  h: { registeredAt: Date | null; pool: PoolHealth },
  now: Date = new Date(),
): CollectionHint | null {
  if (!h.registeredAt || now.getTime() - h.registeredAt.getTime() < SETTLE_MS) return null;
  if (h.pool.total === 0) return "silent";
  if (h.pool.ordinary === 0) return "privacy";
  return null;
}
