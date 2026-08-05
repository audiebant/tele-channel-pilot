"use client";

import {
  tiptapToHtml,
  tiptapToPlainText,
  type TiptapDoc,
} from "@/lib/telegram/html-serializer";
import type { MediaRef } from "@/lib/telegram/payload";

export function MessagePreview({
  doc,
  media,
}: {
  doc: TiptapDoc;
  media: MediaRef[];
}) {
  const html = tiptapToHtml(doc);
  const empty = tiptapToPlainText(doc).length === 0 && media.length === 0;

  return (
    <div className="rounded-2xl bg-neutral-100 p-4">
      <p className="mb-2 text-xs font-medium text-neutral-500">预览（近似 Telegram 气泡）</p>
      <div className="rounded-lg bg-white p-3 shadow-sm">
        {media.length > 0 && (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={`/api/media/file?key=${encodeURIComponent(media[0].key)}`}
            alt=""
            className="mb-2 max-h-60 rounded"
          />
        )}
        {!empty ? (
          <div
            className="break-words text-sm text-neutral-900 [&_a]:text-blue-600 [&_a]:underline [&_pre]:bg-neutral-100 [&_pre]:rounded [&_pre]:p-2"
            // The serializer escapes all text + attributes and emits only a
            // fixed tag whitelist, so this HTML is safe to render.
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <span className="text-sm text-neutral-400">（空内容）</span>
        )}
      </div>
    </div>
  );
}
