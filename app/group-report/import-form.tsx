"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Manual import: paste a chat log. Two shapes are accepted (see
// ManualImportSource): a JSON array [{sender, timestamp?, text}], or plain
// text with blank-line separated blocks whose first line is the sender.
export function ImportForm() {
  const router = useRouter();
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/group-report/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw }),
      });
      const data = await res.json();
      if (res.ok) {
        router.push(`/group-report/${data.id}`);
      } else {
        setMsg({ ok: false, text: data.error ?? "导入失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="import" className="scroll-mt-6 space-y-3 rounded-2xl border border-neutral-200 bg-white p-6">
      <h2 className="text-sm font-semibold text-neutral-700">导入群聊记录</h2>
      <p className="text-xs text-neutral-400">
        粘贴聊天文本：空行分隔每条消息，每块第一行是昵称（可带时间，如「阿明 10:23」）；也支持 JSON 数组
        {`[{"sender": "阿明", "timestamp": "...", "text": "..."}]`}。
      </p>
      <form onSubmit={submit} className="space-y-3">
        <textarea
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          rows={8}
          placeholder={"阿明 10:23\n今天这个模型怎么又改了\n\n小李\n正常，习惯就好"}
          className="block w-full rounded-lg border border-neutral-300 px-3 py-2 font-mono text-xs outline-none focus:border-neutral-900"
        />
        <button
          type="submit"
          disabled={busy || raw.trim().length === 0}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "导入中…" : "导入并创建群报"}
        </button>
      </form>
      {msg && (
        <div
          className={`rounded-lg p-3 text-sm ${
            msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
          }`}
        >
          {msg.text}
        </div>
      )}
    </section>
  );
}
