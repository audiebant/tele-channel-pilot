"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  rectSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { MediaRef } from "@/lib/telegram/payload";
import { MEDIA_MAX } from "@/lib/telegram/constraints";
import { uploadProblem } from "@/lib/media/limits";

export function MediaGroupEditor({
  media,
  onChange,
}: {
  media: MediaRef[];
  onChange: (m: MediaRef[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  // Upload a set of files (shared by picker, paste, and drag-drop). Files Telegram
  // cannot take are named and skipped before any byte leaves the browser.
  const uploadFiles = useCallback(
    async (files: File[]) => {
      const skipped = files.filter((f) => uploadProblem(f) !== null);
      const good = files.filter((f) => uploadProblem(f) === null);
      const skippedNote = skipped.map((f) => `${f.name || "剪贴板图片"}：${uploadProblem(f)}`).join("；");
      if (good.length === 0) {
        if (skippedNote) setError(skippedNote);
        return;
      }
      if (media.length + good.length > MEDIA_MAX) {
        setError(`最多 ${MEDIA_MAX} 个媒体`);
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const added: MediaRef[] = [];
        for (const file of good) {
          const form = new FormData();
          form.append("file", file);
          const res = await fetch("/api/media/upload", { method: "POST", body: form });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "上传失败");
          added.push({ key: data.key, type: data.type === "video" ? "video" : "image" });
        }
        onChange([...media, ...added]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "上传失败");
      } finally {
        setBusy(false);
      }
      // An upload failure outranks the note; otherwise the operator learns what was left out.
      if (skippedNote) setError((current) => current ?? skippedNote);
    },
    [media, onChange],
  );

  // Paste images from anywhere on the page (capture phase so we can intercept
  // before the Tiptap editor would otherwise receive the image). Text pastes
  // fall through to the editor normally.
  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const it of Array.from(items)) {
        if (it.kind === "file") {
          const f = it.getAsFile();
          if (f && (f.type.startsWith("image/") || f.type.startsWith("video/"))) {
            files.push(f);
          }
        }
      }
      if (files.length === 0) return; // plain text/image-less paste: let it through
      e.preventDefault();
      e.stopPropagation();
      void uploadFiles(files);
    }
    document.addEventListener("paste", onPaste, true);
    return () => document.removeEventListener("paste", onPaste, true);
  }, [uploadFiles]);

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = media.findIndex((m) => m.key === active.id);
    const to = media.findIndex((m) => m.key === over.id);
    if (from < 0 || to < 0) return;
    onChange(arrayMove(media, from, to));
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length > 0) void uploadFiles(Array.from(e.dataTransfer.files));
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        className={`flex flex-wrap gap-2 rounded-lg p-2 transition-colors ${
          dragOver ? "bg-neutral-100 ring-2 ring-neutral-300" : ""
        }`}
      >
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={media.map((m) => m.key)} strategy={rectSortingStrategy}>
            {media.map((m) => (
              <SortableItem
                key={m.key}
                item={m}
                onRemove={() => onChange(media.filter((x) => x.key !== m.key))}
              />
            ))}
          </SortableContext>
        </DndContext>
        {media.length === 0 && (
          <p className="px-1 py-6 text-xs text-neutral-400">
            可直接粘贴（Ctrl/⌘+V）或把图片拖到这里
          </p>
        )}
      </div>

      <div className="mt-2 flex items-center gap-3">
        {media.length < MEDIA_MAX && (
          <label className="inline-block cursor-pointer rounded-lg border border-dashed border-neutral-300 px-4 py-2 text-sm text-neutral-500 hover:bg-neutral-50">
            {busy ? "上传中…" : `+ 添加媒体（最多 ${MEDIA_MAX}，可多选）`}
            <input
              ref={inputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              className="hidden"
              onChange={(e) => {
                void uploadFiles(Array.from(e.target.files ?? []));
                if (inputRef.current) inputRef.current.value = "";
              }}
            />
          </label>
        )}
        <span className="text-xs text-neutral-400">
          拖拽 ⠿ 排序；支持粘贴/拖入；多图以相册发送
        </span>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

function SortableItem({
  item,
  onRemove,
}: {
  item: MediaRef;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.key });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className="relative h-24 w-24 overflow-hidden rounded border border-neutral-300"
    >
      {item.type === "image" ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img
          src={`/api/media/file?key=${encodeURIComponent(item.key)}`}
          alt=""
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-neutral-900 text-xs text-white">
          VIDEO
        </div>
      )}
      <button
        {...attributes}
        {...listeners}
        className="absolute left-1 top-1 cursor-grab rounded bg-white/80 px-1 text-xs active:cursor-grabbing"
        title="拖拽排序"
      >
        ⠿
      </button>
      <button
        type="button"
        onClick={onRemove}
        className="absolute right-1 top-1 rounded bg-white/80 px-1 text-xs text-red-600"
        title="移除"
      >
        ×
      </button>
    </div>
  );
}
