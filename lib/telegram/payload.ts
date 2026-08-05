// Send-method routing + validation (the service layer). Decides which Telegram
// method to call based on media COUNT and type, renders the HTML, and assembles
// a clean descriptor. Fetching bytes + building the actual multipart/JSON
// request is the route's job — this module knows nothing about HTTP.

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

export type SendMethod =
  | "sendMessage"
  | "sendPhoto"
  | "sendVideo"
  | "sendMediaGroup";

export interface SendDescriptor {
  method: SendMethod;
  chatId: string;
  /** Rendered Telegram HTML (message text, or caption when media is present). */
  html: string;
  hasText: boolean;
  media: MediaRef[];
  /** JSON string of {inline_keyboard: ...} when buttons are present. */
  replyMarkup?: string;
}

export type BuildResult =
  | { ok: true; descriptor: SendDescriptor }
  | { ok: false; message: string };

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
  const hasText = textLen > 0;
  const replyMarkup =
    buttons && buttons.length > 0
      ? JSON.stringify({ inline_keyboard: buttons })
      : undefined;

  // No media -> plain text message.
  if (media.length === 0) {
    if (!hasText) return { ok: false, message: "内容不能为空" };
    if (textLen > TEXT_MAX) {
      return { ok: false, message: `纯文本超过 ${TEXT_MAX} 字符上限` };
    }
    return {
      ok: true,
      descriptor: { method: "sendMessage", chatId, html, hasText, media: [], replyMarkup },
    };
  }

  // With media -> caption limit applies.
  if (hasText && textLen > CAPTION_MAX) {
    return { ok: false, message: `媒体说明超过 ${CAPTION_MAX} 字符上限` };
  }

  if (media.length === 1) {
    const method: SendMethod = media[0].type === "video" ? "sendVideo" : "sendPhoto";
    return { ok: true, descriptor: { method, chatId, html, hasText, media, replyMarkup } };
  }

  // 2..10 -> album (Telegram allows mixed photo/video in a media group).
  return {
    ok: true,
    descriptor: { method: "sendMediaGroup", chatId, html, hasText, media, replyMarkup },
  };
}

/** Drop empty buttons/rows so we never send a degenerate inline_keyboard. */
export function cleanButtons(b: ButtonDef[][] | null): ButtonDef[][] | null {
  if (!b) return null;
  const cleaned = b
    .map((row) => row.filter((x) => x.text.trim() && x.url.trim()))
    .filter((row) => row.length > 0);
  return cleaned.length > 0 ? cleaned : null;
}
