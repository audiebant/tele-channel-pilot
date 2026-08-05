"use client";

import { useState } from "react";
import type { MediaRef } from "@/lib/telegram/payload";

export function MediaUploader({
  media,
  onChange,
}: {
  media: MediaRef[];
  onChange: (m: MediaRef[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/media/upload", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "上传失败");
      onChange([{ key: data.key, type: "image" }]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  }

  const current = media[0];

  return (
    <div>
      {current ? (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/media/file?key=${encodeURIComponent(current.key)}`}
            alt=""
            className="h-24 w-24 rounded border border-neutral-300 object-cover"
          />
          <button
            type="button"
            className="text-sm text-red-600 hover:underline"
            onClick={() => onChange([])}
          >
            移除图片
          </button>
        </div>
      ) : (
        <label className="inline-block cursor-pointer rounded-lg border border-dashed border-neutral-300 px-4 py-3 text-sm text-neutral-500 hover:bg-neutral-50">
          {busy ? "上传中…" : "选择图片（M1 仅单图）"}
          <input type="file" accept="image/*" className="hidden" onChange={onFile} />
        </label>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
