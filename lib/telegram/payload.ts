// Send-method routing + parameter building (the service layer).
// Decides which Telegram method to call based on media COUNT (no type
// discrimination) and assembles the request fields. Media bytes are fetched
// by the route from storage at publish time; this module only names the keys.

import {
  tiptapToHtml,
  tiptapToPlainText,
  type TiptapDoc,
} from "./html-serializer";
import { CAPTION_MAX, MEDIA_MAX, TEXT_MAX } from "./constraints";

export interface MediaRef {
  key: string;
  type: "image" | "video";
}
export interface ButtonDef {
  text: string;
  url: string;
}

export type SendMethod = "sendMessage" | "sendPhoto" | "sendMediaGroup";

export interface SendDescriptor {
  method: SendMethod;
  /** Form/JSON fields (without the file payload). */
  fields: Record<string, string>;
  /** MinIO object keys the route must fetch and attach. */
  mediaKeys: string[];
}

export interface BuildOk {
  ok: true;
  descriptor: SendDescriptor;
}
export interface BuildErr {
  ok: false;
  message: string;
}
export type BuildResult = BuildOk | BuildErr;

export function buildSendDescriptor(opts: {
  doc: TiptapDoc;
  media: MediaRef[];
  buttons: ButtonDef[][] | null;
  chatId: string;
}): BuildResult {
  const { doc, media, buttons, chatId } = opts;

  if (media.length > MEDIA_MAX) {
    return { ok: false, message: `媒体数量超出上限（最多 ${MEDIA_MAX} 张）` };
  }

  const html = tiptapToHtml(doc);
  const textLen = tiptapToPlainText(doc).length;
  const replyMarkup = buttons
    ? JSON.stringify({ inline_keyboard: buttons })
    : undefined;

  // No media -> plain text message.
  if (media.length === 0) {
    if (textLen === 0) return { ok: false, message: "内容不能为空" };
    if (textLen > TEXT_MAX) {
      return { ok: false, message: `纯文本超过 ${TEXT_MAX} 字符上限` };
    }
    const fields: Record<string, string> = {
      chat_id: chatId,
      text: html,
      parse_mode: "HTML",
    };
    if (replyMarkup) fields.reply_markup = replyMarkup;
    return {
      ok: true,
      descriptor: { method: "sendMessage", fields, mediaKeys: [] },
    };
  }

  // With media -> caption (only when there is text).
  if (textLen > CAPTION_MAX) {
    return { ok: false, message: `图片说明超过 ${CAPTION_MAX} 字符上限` };
  }
  const fields: Record<string, string> = { chat_id: chatId, parse_mode: "HTML" };
  if (textLen > 0) fields.caption = html;
  if (replyMarkup) fields.reply_markup = replyMarkup;

  if (media.length === 1) {
    return {
      ok: true,
      descriptor: { method: "sendPhoto", fields, mediaKeys: [media[0].key] },
    };
  }

  // Multi-image albums arrive in M2.
  return { ok: false, message: "多图相册尚未支持（将在后续版本提供）" };
}
