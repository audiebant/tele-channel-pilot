// Pure Telegram-domain publish: validate, build, and dispatch a send.
// No DB, no status logic — callers (publish route, retry, cron) own persistence
// via lib/posts/settle. Keeps the publish path DRY across sync + scheduled flows.

import {
  buildSendDescriptor,
  type SendDescriptor,
  type MediaRef,
  type ButtonDef,
} from "./payload";
import { tgJson, tgForm, type TgMessage, type TgResponse } from "./client";
import { mapTelegramError, mapNetworkError, type FriendlyError } from "./errors";
import { getStorage } from "@/lib/media/storage-adapter";
import type { TiptapDoc } from "./html-serializer";

export interface PublishInput {
  contentJson: unknown;
  mediaJson: unknown;
  buttonsJson: unknown;
  chatId: string;
  token: string;
}

export interface PublishOutcome {
  ok: boolean;
  /** Every message the send created, in order: one — or an album's N. Empty when !ok. */
  messageIds: number[];
  error?: FriendlyError;
  rawError?: string;
}

export async function publishPost(input: PublishInput): Promise<PublishOutcome> {
  const built = buildSendDescriptor({
    doc: input.contentJson as TiptapDoc,
    media: input.mediaJson as MediaRef[],
    buttons: (input.buttonsJson ?? null) as ButtonDef[][] | null,
    chatId: input.chatId,
  });
  if (!built.ok) {
    return { ok: false, messageIds: [], error: { kind: "unknown", message: built.message } };
  }
  try {
    const result = await executeSend(input.token, built.descriptor);
    if (!result.ok) {
      return {
        ok: false,
        messageIds: [],
        error: mapTelegramError(result),
        rawError: `[${result.error_code}] ${result.description}`,
      };
    }
    // sendMediaGroup answers with an array; the single-message methods with the message itself.
    const sent = Array.isArray(result.result) ? result.result : [result.result];
    return { ok: true, messageIds: sent.map((m) => m.message_id) };
  } catch {
    return { ok: false, messageIds: [], error: mapNetworkError(), rawError: "network error" };
  }
}

/** Build + dispatch the actual Telegram request for a descriptor. */
export async function executeSend(
  token: string,
  d: SendDescriptor,
): Promise<TgResponse<TgMessage | TgMessage[]>> {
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
  return tgForm<TgMessage[]>(token, "sendMediaGroup", form);
}
