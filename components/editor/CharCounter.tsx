"use client";

import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import { limitFor } from "@/lib/telegram/constraints";

export function CharCounter({
  doc,
  hasMedia,
}: {
  doc: TiptapDoc;
  hasMedia: boolean;
}) {
  const len = tiptapToPlainText(doc).length;
  const limit = limitFor(hasMedia);
  const over = len > limit;
  return (
    <span className={over ? "text-xs font-medium text-red-600" : "text-xs text-neutral-400"}>
      {len} / {limit}
      {over ? "（超限）" : ""}
    </span>
  );
}
