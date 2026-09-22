"use client";

import { useState } from "react";

export interface PromptVersionRow {
  id: string;
  kind: "analysis" | "image";
  version: number;
  prompt: string;
  params: Record<string, unknown>;
  active: boolean;
  note: string | null;
  createdAt: string;
}

const KIND_META: Record<"analysis" | "image", { title: string; hint: string }> = {
  analysis: { title: "内容理解（analysis）", hint: "系统提示词。输出契约是 JSON 对象，删掉字段约定会导致草稿校验失败。" },
  image: { title: "生图（image）", hint: "生图模板，必须包含 {imagePrompt} 占位符；模型每次生成的话题内容会填入其中。" },
};

function ParamsFields({
  kind,
  params,
  onChange,
}: {
  kind: "analysis" | "image";
  params: Record<string, string>;
  onChange: (patch: Record<string, string>) => void;
}) {
  const input =
    "mt-1 block w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900";
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {kind === "analysis" && (
        <>
          <label className="text-xs text-neutral-500">
            temperature
            <input
              value={params.temperature ?? ""}
              onChange={(e) => onChange({ temperature: e.target.value })}
              placeholder="0.3"
              className={input}
            />
          </label>
          <label className="text-xs text-neutral-500">
            maxTokens
            <input
              value={params.maxTokens ?? ""}
              onChange={(e) => onChange({ maxTokens: e.target.value })}
              placeholder="4096"
              className={input}
            />
          </label>
        </>
      )}
      <label className="text-xs text-neutral-500">
        model（留空用 env）
        <input
          value={params.model ?? ""}
          onChange={(e) => onChange({ model: e.target.value })}
          placeholder={kind === "analysis" ? "glm-5.2" : "glm-image"}
          className={input}
        />
      </label>
      {kind === "image" && (
        <label className="text-xs text-neutral-500">
          size（留空用默认）
          <input
            value={params.size ?? ""}
            onChange={(e) => onChange({ size: e.target.value })}
            placeholder="1280x1280"
            className={input}
          />
        </label>
      )}
    </div>
  );
}

function KindSection({ versions }: { versions: PromptVersionRow[] }) {
  const kind = versions[0].kind;
  const active = versions.find((v) => v.active) ?? versions[0];
  const [prompt, setPrompt] = useState(active.prompt);
  const [params, setParams] = useState<Record<string, string>>(
    Object.fromEntries(
      Object.entries(active.params).map(([k, v]) => [k, String(v)]),
    ),
  );
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const numeric: Record<string, unknown> = {};
      for (const key of ["temperature", "maxTokens"]) {
        if (params[key]) numeric[key] = Number(params[key]);
      }
      for (const key of ["model", "size"]) {
        if (params[key]) numeric[key] = params[key];
      }
      const res = await fetch("/api/group-report/prompts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, prompt, params: numeric, note: note || undefined }),
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ ok: true, text: `已保存为 v${data.version} 并生效` });
        setTimeout(() => window.location.reload(), 800);
      } else {
        setMsg({ ok: false, text: data.error ?? "保存失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  async function activate(id: string, version: number) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/group-report/prompts/${id}/activate`, { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setMsg({ ok: true, text: `已回滚到 v${version}` });
        setTimeout(() => window.location.reload(), 800);
      } else {
        setMsg({ ok: false, text: data.error ?? "操作失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6">
      <div>
        <h2 className="text-sm font-semibold text-neutral-700">{KIND_META[kind].title}</h2>
        <p className="mt-1 text-xs text-neutral-400">{KIND_META[kind].hint}</p>
      </div>

      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={12}
        className="block w-full rounded-lg border border-neutral-300 px-3 py-2 font-mono text-xs outline-none focus:border-neutral-900"
      />
      <ParamsFields
        kind={kind}
        params={params}
        onChange={(patch) => setParams((p) => ({ ...p, ...patch }))}
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="变更说明（可选）"
          className="flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-neutral-900"
        />
        <button
          type="button"
          onClick={save}
          disabled={busy || prompt.trim().length === 0}
          className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          {busy ? "处理中…" : "保存为新版本"}
        </button>
      </div>

      {msg && (
        <div
          className={`rounded-lg p-3 text-sm ${
            msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
          }`}
        >
          {msg.text}
        </div>
      )}

      <table className="w-full text-sm">
        <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
          <tr>
            <th className="px-3 py-2 font-medium">版本</th>
            <th className="px-3 py-2 font-medium">说明</th>
            <th className="px-3 py-2 font-medium">创建时间</th>
            <th className="px-3 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {versions.map((v) => (
            <tr key={v.id} className="border-t border-neutral-100">
              <td className="px-3 py-2">
                v{v.version}
                {v.active && (
                  <span className="ml-2 rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-700">
                    当前
                  </span>
                )}
              </td>
              <td className="px-3 py-2 text-neutral-500">{v.note ?? "—"}</td>
              <td className="px-3 py-2 text-neutral-500">{v.createdAt}</td>
              <td className="px-3 py-2 text-right">
                <button
                  type="button"
                  onClick={() => activate(v.id, v.version)}
                  disabled={busy || v.active}
                  className="text-neutral-900 hover:underline disabled:opacity-30"
                >
                  启用
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function PromptStudio({ versions }: { versions: PromptVersionRow[] }) {
  const analysis = versions.filter((v) => v.kind === "analysis");
  const image = versions.filter((v) => v.kind === "image");
  return (
    <div className="space-y-6">
      {analysis.length > 0 && <KindSection versions={analysis} />}
      {image.length > 0 && <KindSection versions={image} />}
    </div>
  );
}
