"use client";

import {
  tiptapToHtml,
  tiptapToPlainText,
  type TiptapDoc,
} from "@/lib/telegram/html-serializer";
import { cleanButtons, type MediaRef, type ButtonDef } from "@/lib/telegram/payload";

export function MessagePreview({
  doc,
  media,
  buttons,
}: {
  doc: TiptapDoc;
  media: MediaRef[];
  buttons: ButtonDef[][] | null;
}) {
  const html = tiptapToHtml(doc);
  const empty = tiptapToPlainText(doc).length === 0 && media.length === 0;
  const cleanRows = cleanButtons(buttons);

  return (
    <div className="rounded-2xl bg-neutral-100 p-4">
      <p className="mb-2 text-xs font-medium text-neutral-500">预览（近似 Telegram 气泡）</p>
      <div className="rounded-lg bg-white p-3 shadow-sm">
        {media.length > 0 && (
          <div className={media.length > 1 ? "mb-2 grid grid-cols-2 gap-1" : "mb-2"}>
            {media.slice(0, 4).map((m, i) =>
              m.type === "image" ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  key={m.key}
                  src={`/api/media/file?key=${encodeURIComponent(m.key)}`}
                  alt=""
                  className="max-h-40 w-full rounded object-cover"
                />
              ) : (
                <div
                  key={m.key + i}
                  className="flex h-20 items-center justify-center rounded bg-neutral-900 text-xs text-white"
                >
                  VIDEO
                </div>
              ),
            )}
            {media.length > 4 && (
              <div className="flex h-20 items-center justify-center rounded bg-neutral-200 text-sm text-neutral-500">
                +{media.length - 4}
              </div>
            )}
          </div>
        )}

        {!empty ? (
          <div
            className="break-words whitespace-pre-wrap text-sm text-neutral-900 [&_a]:text-blue-600 [&_a]:underline [&_pre]:bg-neutral-100 [&_pre]:rounded [&_pre]:p-2"
            // This is the HTML that goes to Telegram, so the preview shows
            // exactly what the channel will get. Its only line break is a
            // "\n" (Telegram has no <br>) and a browser collapses newlines
            // unless told otherwise — hence whitespace-pre-wrap. The
            // serializer escapes all text + attributes and emits only a
            // fixed tag whitelist, so this HTML is safe to render.
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <span className="text-sm text-neutral-400">（空内容）</span>
        )}

        {cleanRows && cleanRows.length > 0 && (
          <div className="mt-2 space-y-1">
            {cleanRows.map((row, ri) => (
              <div key={ri} className="flex flex-wrap gap-1">
                {row.map((b, bi) => (
                  <span
                    key={bi}
                    className="rounded bg-blue-50 px-2 py-1 text-xs text-blue-700"
                  >
                    {b.text}
                  </span>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
