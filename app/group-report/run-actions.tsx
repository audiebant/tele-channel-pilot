"use client";

import { useState } from "react";

// Stage buttons for one report run. The server re-checks every guard — the
// disabled states here are hints, not the enforcement.
export function RunActions({
  reportId,
  status,
  errorCode,
  hasDraft,
  postId,
  channels,
}: {
  reportId: string;
  status: string;
  errorCode: string | null;
  hasDraft: boolean;
  postId: string | null;
  channels: { id: number; label: string }[];
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [channelId, setChannelId] = useState<string>(channels[0] ? String(channels[0].id) : "");

  async function call(step: string, path: string, body?: unknown) {
    setBusy(step);
    setMsg(null);
    try {
      const res = await fetch(`/api/group-report/runs/${reportId}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data = await res.json();
      if (res.ok) {
        if (step === "publish") {
          setMsg({ ok: true, text: "已提交，等待定时发布（约 1 分钟内由定时任务发出）" });
          setTimeout(() => window.location.reload(), 1200);
        } else {
          window.location.reload();
        }
      } else {
        setMsg({ ok: false, text: data.error ?? "操作失败" });
      }
    } catch {
      setMsg({ ok: false, text: "网络错误，请稍后重试" });
    } finally {
      setBusy(null);
    }
  }

  const isPublishFailure = (errorCode ?? "").startsWith("POST_");
  const canAnalyze = status === "IMPORTED" || (status === "FAILED" && !hasDraft);
  const canImage =
    status === "DRAFT_READY" ||
    status === "IMAGE_READY" ||
    (status === "FAILED" && hasDraft && !isPublishFailure);
  const canPublish = (status === "IMAGE_READY" && !postId) || (status === "FAILED" && isPublishFailure);

  const btn =
    "rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed";
  const primary = `${btn} bg-neutral-900 text-white`;
  const secondary = `${btn} border border-neutral-300 text-neutral-700`;

  if (status === "SUBMITTED" || status === "PUBLISHED") {
    return (
      <div className="space-y-2">
        <p className="text-sm text-neutral-600">
          {status === "PUBLISHED" ? "该群报已发布。" : "已提交，等待定时任务发布。"}
        </p>
        {postId && (
          <a href={`/posts/${postId}/history`} className="text-sm text-neutral-900 hover:underline">
            查看关联帖子（#{postId}）→
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primary}
          disabled={busy !== null || !canAnalyze}
          onClick={() => call("analyze", "analyze")}
        >
          {busy === "analyze" ? "理解中（约 10-60 秒）…" : status === "IMPORTED" ? "① 内容理解" : "重新理解"}
        </button>
        <button
          type="button"
          className={secondary}
          disabled={busy !== null || !canImage}
          onClick={() => call("image", "generate-image")}
        >
          {busy === "image"
            ? "生图中（约 20-60 秒）…"
            : status === "DRAFT_READY"
              ? "② 生成图片"
              : "重新生成图片"}
        </button>
      </div>

      {canPublish && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-neutral-50 p-3">
          <span className="text-xs text-neutral-500">发布到</span>
          <select
            value={channelId}
            onChange={(e) => setChannelId(e.target.value)}
            className="rounded-lg border border-neutral-300 px-2 py-1.5 text-sm"
          >
            {channels.length === 0 && <option value="">（先绑定频道）</option>}
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={primary}
            disabled={busy !== null || channels.length === 0 || !channelId}
            onClick={() => call("publish", "publish", { channelId: Number(channelId) })}
          >
            {busy === "publish"
              ? "提交中…"
              : isPublishFailure
                ? "重新转帖并发到频道"
                : "③ 确认并发到频道"}
          </button>
        </div>
      )}

      {msg && (
        <div
          className={`rounded-lg p-3 text-sm ${
            msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"
          }`}
        >
          {msg.text}
        </div>
      )}
    </div>
  );
}
