import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { tiptapToHtml, tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import { limitFor } from "@/lib/telegram/constraints";
import type { GroupReportDraft } from "@/lib/group-report/types";
import { EXCLUDE_REASON_LABEL, type ExcludeReason } from "@/lib/group-report/corpus-cleaning";
import { formatInAppZ } from "@/lib/time";
import { canEditCaption } from "@/lib/group-report/run-state-machine";
import { RunActions } from "../run-actions";
import { CaptionEditor } from "../caption-editor";
import { STATUS_LABEL, STATUS_STYLE } from "../status";

export default async function GroupReportDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const id = BigInt((await params).id);

  const report = await prisma.groupReport.findUnique({
    where: { id },
    include: { images: { orderBy: { createdAt: "desc" } } },
  });
  if (!report) notFound();

  const ids = (report.sourceMessageIds as string[]).map(BigInt);
  const [messages, channels] = await Promise.all([
    prisma.groupMessage.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" } }),
    prisma.botConfig.findMany({ select: { id: true, label: true }, orderBy: { createdAt: "asc" } }),
  ]);

  const draftJson = report.draftJson as { draft?: GroupReportDraft; captionDoc?: TiptapDoc } | null;
  const draft = draftJson?.draft ?? null;
  const captionDoc = draftJson?.captionDoc ?? null;
  const captionHtml = captionDoc ? tiptapToHtml(captionDoc) : null;
  const captionLen = captionDoc ? tiptapToPlainText(captionDoc).length : 0;
  // Editable exactly while no live Post carries the caption; after that the
  // Post is what gets edited in place.
  const editable = captionDoc !== null && canEditCaption(report).ok;
  const [currentImage, ...olderImages] = report.images;

  // What the transcript left out at analysis time (corpus cleaning) — nothing on
  // reports analysed before the rules existed. The messages themselves are untouched.
  const excluded = (Array.isArray(report.excludedJson) ? report.excludedJson : []) as {
    id: string;
    reason: ExcludeReason;
  }[];
  const excludedById = new Map(excluded.map((e) => [e.id, e.reason]));
  const excludedByReason = (["link_only", "ad", "meaningless"] as const)
    .map((r) => `${EXCLUDE_REASON_LABEL[r]} ${excluded.filter((e) => e.reason === r).length}`)
    .join(" · ");

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-neutral-900">
              群报 #{report.id.toString()}
            </h1>
            <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[report.status]}`}>
              {STATUS_LABEL[report.status]}
            </span>
          </div>
          <Link href="/group-report" className="text-sm text-neutral-600 hover:underline">
            ← 群报列表
          </Link>
        </header>

        {report.errorCode && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-600">
            <p className="font-medium">
              失败：{report.errorCode}
              {report.generatorVersion && (
                <span className="ml-2 text-xs text-red-400">{report.generatorVersion}</span>
              )}
            </p>
            {report.errorMessage && <p className="mt-1">{report.errorMessage}</p>}
          </div>
        )}

        <section className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6">
          <RunActions
            reportId={report.id.toString()}
            status={report.status}
            errorCode={report.errorCode}
            hasDraft={draft !== null}
            postId={report.publishPostId?.toString() ?? null}
            channels={channels}
          />
          <p className="text-xs text-neutral-400">
            流程：导入 → 内容理解 → 生成图片 → 确认发布（转成定时帖子，由现有定时任务发出）
          </p>
          {/* A run that got through after an automatic retry keeps its note — grey, no errorCode. */}
          {report.errorMessage && !report.errorCode && (
            <p className="text-xs text-neutral-500">{report.errorMessage}</p>
          )}
        </section>

        {draft && (
          <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-neutral-700">图文草稿</h2>
              {editable ? (
                <span className="text-xs text-neutral-400">文案可直接编辑，保存后生效</span>
              ) : (
                <span
                  className={`text-xs ${
                    captionLen > limitFor(true) ? "text-red-500" : "text-neutral-400"
                  }`}
                >
                  文案长度 {captionLen}/{limitFor(true)}
                </span>
              )}
            </div>
            {editable && captionDoc ? (
              <CaptionEditor reportId={report.id.toString()} captionDoc={captionDoc} />
            ) : (
              captionHtml && (
                <div
                  className="whitespace-pre-line text-sm leading-6 text-neutral-800 [&_a]:text-blue-600 [&_a]:underline"
                  dangerouslySetInnerHTML={{ __html: captionHtml }}
                />
              )
            )}
            <dl className="grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 text-xs text-neutral-500 sm:grid-cols-4">
              <div>
                <dt className="text-neutral-400">情绪</dt>
                <dd>{draft.sentiment}</dd>
              </div>
              <div>
                <dt className="text-neutral-400">话题</dt>
                <dd>{draft.topics.join("、") || "—"}</dd>
              </div>
              <div>
                <dt className="text-neutral-400">视觉主题</dt>
                <dd>{draft.theme}</dd>
              </div>
              <div>
                <dt className="text-neutral-400">Prompt 版本</dt>
                <dd>{report.promptVersion ?? "—"}</dd>
              </div>
            </dl>
            <details className="text-xs text-neutral-500">
              <summary className="cursor-pointer">生图提示词</summary>
              <p className="mt-2 whitespace-pre-wrap rounded-lg bg-neutral-50 p-3">{draft.imagePrompt}</p>
            </details>
          </section>
        )}

        {report.images.length > 0 && (
          <section className="space-y-3 rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="text-sm font-semibold text-neutral-700">
              生成图（{report.images.length}）
            </h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <figure className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/media/file?key=${encodeURIComponent(currentImage.objectKey)}`}
                  alt={`群报生成图 第${currentImage.attempt}次`}
                  className="w-full rounded-xl border border-neutral-200"
                />
                <figcaption className="text-xs text-neutral-400">
                  当前（第 {currentImage.attempt} 次生成 · {currentImage.model}）
                </figcaption>
              </figure>
              {olderImages.map((img) => (
                <figure key={img.id.toString()} className="space-y-1 opacity-70">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/media/file?key=${encodeURIComponent(img.objectKey)}`}
                    alt={`历史生成图 第${img.attempt}次`}
                    className="w-full rounded-xl border border-neutral-200"
                  />
                  <figcaption className="text-xs text-neutral-400">第 {img.attempt} 次（历史）</figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-neutral-200 bg-white p-6">
          <details className="text-sm text-neutral-600">
            <summary className="cursor-pointer font-semibold text-neutral-700">
              原始群消息（{messages.length} 条
              {excluded.length > 0 ? `，参与总结 ${messages.length - excluded.length} 条` : ""}）
            </summary>
            {excluded.length > 0 && (
              <p className="mt-2 text-xs text-neutral-500">
                已排除 {excluded.length} 条（{excludedByReason}）— 不参与总结，原文未改动
              </p>
            )}
            <div className="mt-3 max-h-96 space-y-1 overflow-y-auto text-xs">
              {messages.map((m) => {
                const reason = excludedById.get(m.id.toString());
                return (
                  <p key={m.id.toString()} className={reason ? "text-neutral-400" : "text-neutral-600"}>
                    <span className="text-neutral-400">[{m.sentAt ? formatInAppZ(m.sentAt) : "时间未知"}]</span>{" "}
                    <b>{m.sender}</b>：{m.text}
                    {reason && <span className="ml-1 text-amber-600">（已排除：{EXCLUDE_REASON_LABEL[reason]}）</span>}
                  </p>
                );
              })}
            </div>
          </details>
        </section>
      </div>
    </main>
  );
}
