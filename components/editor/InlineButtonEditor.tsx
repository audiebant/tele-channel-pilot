"use client";

import type { ButtonDef } from "@/lib/telegram/payload";

export function InlineButtonEditor({
  buttons,
  onChange,
}: {
  buttons: ButtonDef[][];
  onChange: (b: ButtonDef[][]) => void;
}) {
  const setRow = (ri: number, row: ButtonDef[]) =>
    onChange(buttons.map((r, i) => (i === ri ? row : r)));

  return (
    <div className="space-y-2">
      {buttons.map((row, ri) => (
        <div key={ri} className="flex flex-wrap items-center gap-1">
          {row.map((btn, bi) => (
            <div
              key={bi}
              className="flex items-center gap-1 rounded border border-neutral-300 p-1"
            >
              <input
                value={btn.text}
                onChange={(e) =>
                  setRow(ri, row.map((b, j) => (j === bi ? { ...b, text: e.target.value } : b)))
                }
                placeholder="按钮文字"
                className="w-20 text-xs outline-none"
              />
              <input
                value={btn.url}
                onChange={(e) =>
                  setRow(ri, row.map((b, j) => (j === bi ? { ...b, url: e.target.value } : b)))
                }
                placeholder="https://"
                className="w-28 text-xs outline-none"
              />
              <button
                type="button"
                onClick={() => setRow(ri, row.filter((_, j) => j !== bi))}
                className="text-xs text-red-600"
                title="删除按钮"
              >
                ×
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => setRow(ri, [...row, { text: "", url: "" }])}
            className="rounded border border-dashed border-neutral-300 px-2 py-1 text-xs text-neutral-500"
          >
            + 按钮
          </button>
          <button
            type="button"
            onClick={() => onChange(buttons.filter((_, i) => i !== ri))}
            className="text-xs text-red-600"
          >
            删行
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...buttons, []])}
        className="rounded border border-dashed border-neutral-300 px-2 py-1 text-xs text-neutral-500"
      >
        + 新行
      </button>
    </div>
  );
}
