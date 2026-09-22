// normalize.ts — TelegramMessage → NormalizedGroupMessage (design boundary #1:
// the collection layer and the understanding layer never touch directly).
// Pure. Only text/caption messages in group/supergroup chats become messages;
// everything else (private chats, channel posts, media-only, service updates)
// is ignorable and returns null.

import type { NormalizedGroupMessage } from "../types";

export interface TelegramChat {
  id: number;
  type: string; // "private" | "group" | "supergroup" | "channel"
  title?: string;
}

export interface TelegramUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
}

export interface TelegramMessagePayload {
  message_id: number;
  date: number; // unix seconds
  text?: string;
  caption?: string;
  chat: TelegramChat;
  from?: TelegramUser;
}

export interface TelegramUpdatePayload {
  update_id: number;
  message?: TelegramMessagePayload;
  edited_message?: TelegramMessagePayload;
}

export interface NormalizedFromTelegram {
  message: NormalizedGroupMessage;
  chatId: string;
  chatTitle: string | null;
}

function senderName(from: TelegramUser | undefined): string {
  if (!from) return "未知成员";
  if (from.username) return from.username;
  const name = [from.first_name, from.last_name].filter(Boolean).join(" ");
  return name || `用户${from.id}`;
}

/** Pure: Telegram update → normalized message, or null when ignorable. */
export function normalizeTelegramUpdate(update: unknown): NormalizedFromTelegram | null {
  const u = update as TelegramUpdatePayload | null;
  const msg = u?.message ?? u?.edited_message;
  if (typeof u?.update_id !== "number" || !msg || typeof msg.message_id !== "number") return null;
  if (msg.chat?.type !== "group" && msg.chat?.type !== "supergroup") return null;
  const text = (msg.text ?? msg.caption ?? "").trim();
  if (text.length === 0) return null;

  return {
    message: {
      sender: senderName(msg.from),
      sentAt: new Date(msg.date * 1000),
      text,
      externalId: String(u.update_id), // dedup key — one update, one row
    },
    chatId: String(msg.chat.id),
    chatTitle: msg.chat.title ?? null,
  };
}
