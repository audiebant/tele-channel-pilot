// Publishing statistics dashboard. Server-rendered; editors see only their own
// posts/logs, admins see everything.

import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import type { PostStatus } from "@prisma/client";

const STATUS_LABEL: Record<PostStatus, string> = {
  DRAFT: "草稿",
  SCHEDULED: "已排期",
  SENDING: "发送中",
  PUBLISHED: "已发布",
  FAILED: "失败",
};

export default async function StatsPage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  const owned = user.role === "ADMIN" ? {} : { authorId: BigInt(user.sub) };
  const postWhere = { deletedAt: null, ...owned };

  const statusCounts = await prisma.post.groupBy({
    by: ["status"],
    where: postWhere,
    _count: { _all: true },
  });
  const byChannelStatus = await prisma.post.groupBy({
    by: ["channelId", "status"],
    where: postWhere,
    _count: { _all: true },
  });
  const channels = await prisma.botConfig.findMany({ select: { id: true, label: true } });
  const recentLogs = await prisma.postLog.findMany({
    where: user.role === "ADMIN" ? {} : { post: { authorId: BigInt(user.sub) } },
    orderBy: { createdAt: "desc" },
    take: 10,
    include: { post: { select: { id: true } } },
  });

  const count = (s: PostStatus) =>
    statusCounts.find((c) => c.status === s)?._count._all ?? 0;
  const published = count("PUBLISHED");
  const failed = count("FAILED");
  const successRate =
    published + failed > 0 ? Math.round((published / (published + failed)) * 100) : null;

  // per-channel aggregation
  const channelLabel = (id: number | null) =>
    id === null ? "未选择" : channels.find((c) => c.id === id)?.label ?? `#${id}`;
  const channelIds = Array.from(
    new Set(byChannelStatus.map((r) => (r.channelId as number | null) ?? null)),
  );
  const perChannel = channelIds.map((cid) => {
    const rows = byChannelStatus.filter((r) => (r.channelId as number | null) ?? null === cid);
    const total = rows.reduce((s, r) => s + r._count._all, 0);
    const pub = rows.find((r) => r.status === "PUBLISHED")?._count._all ?? 0;
    return { label: channelLabel(cid), total, published: pub };
  });

  const CARDS: { key: PostStatus; val: number }[] = [
    { key: "PUBLISHED", val: published },
    { key: "SCHEDULED", val: count("SCHEDULED") },
    { key: "DRAFT", val: count("DRAFT") },
    { key: "FAILED", val: failed },
  ];
  const CARD_STYLE: Record<PostStatus, string> = {
    DRAFT: "bg-neutral-50 text-neutral-700",
    SCHEDULED: "bg-blue-50 text-blue-700",
    PUBLISHED: "bg-green-50 text-green-700",
    SENDING: "bg-yellow-50 text-yellow-700",
    FAILED: "bg-red-50 text-red-700",
  };

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回列表
        </a>
        <h1 className="mt-2 mb-6 text-2xl font-semibold text-neutral-900">发布统计</h1>

        <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {CARDS.map((c) => (
            <div key={c.key} className={`rounded-2xl p-4 ${CARD_STYLE[c.key]}`}>
              <div className="text-3xl font-semibold">{c.val}</div>
              <div className="text-sm">{STATUS_LABEL[c.key]}</div>
            </div>
          ))}
        </div>

        {successRate !== null && (
          <p className="mb-8 text-sm text-neutral-600">
            发布成功率：<b>{successRate}%</b>（{published} 成功 / {published + failed} 次尝试）
          </p>
        )}

        <section className="mb-8">
          <h2 className="mb-3 text-sm font-semibold text-neutral-700">按频道</h2>
          {perChannel.length === 0 ? (
            <p className="text-sm text-neutral-400">暂无数据</p>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                  <tr>
                    <th className="px-4 py-2 font-medium">频道</th>
                    <th className="px-4 py-2 font-medium">总数</th>
                    <th className="px-4 py-2 font-medium">已发布</th>
                  </tr>
                </thead>
                <tbody>
                  {perChannel.map((c, i) => (
                    <tr key={i} className="border-t border-neutral-100">
                      <td className="px-4 py-3 text-neutral-900">{c.label}</td>
                      <td className="px-4 py-3 text-neutral-600">{c.total}</td>
                      <td className="px-4 py-3 text-green-700">{c.published}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-sm font-semibold text-neutral-700">最近活动</h2>
          {recentLogs.length === 0 ? (
            <p className="text-sm text-neutral-400">暂无记录</p>
          ) : (
            <ul className="space-y-2">
              {recentLogs.map((l) => (
                <li
                  key={l.id.toString()}
                  className="flex items-center justify-between rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm"
                >
                  <span>
                    <span className="text-neutral-900">{l.action}</span>{" "}
                    <span className={l.outcome === "SUCCESS" ? "text-green-600" : "text-red-600"}>
                      {l.outcome}
                    </span>
                    {l.errorMessage && <span className="text-neutral-500"> · {l.errorMessage}</span>}
                  </span>
                  <span className="text-xs text-neutral-400">
                    #{l.post?.id.toString() ?? "?"} · {l.createdAt.toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
