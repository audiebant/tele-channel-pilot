import { redirect } from "next/navigation";
import Link from "next/link";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import type { GroupReportStatus } from "@prisma/client";
import type { GroupReportDraft } from "@/lib/group-report/types";
import { ImportForm } from "./import-form";
import { STATUS_LABEL, STATUS_STYLE } from "./status";

const FILTERS: { key: GroupReportStatus | "ALL"; label: string }[] = [
  { key: "ALL", label: "全部" },
  { key: "IMPORTED", label: "待理解" },
  { key: "DRAFT_READY", label: "草稿就绪" },
  { key: "IMAGE_READY", label: "图片就绪" },
  { key: "SUBMITTED", label: "待发布" },
  { key: "PUBLISHED", label: "已发布" },
  { key: "FAILED", label: "失败" },
];

export default async function GroupReportPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const isAdmin = user.role === "ADMIN";

  const { status } = await searchParams;
  const reports = await prisma.groupReport.findMany({
    where: status ? { status: status as GroupReportStatus } : {},
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { _count: { select: { images: true } } },
  });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-900">群报</h1>
          <div className="flex items-center gap-3 text-sm">
            {isAdmin && (
              <>
                <Link href="/group-report/sources" className="text-neutral-600 hover:underline">
                  采集来源
                </Link>
                <Link href="/group-report/prompts" className="text-neutral-600 hover:underline">
                  Prompt 版本
                </Link>
              </>
            )}
            <Link href="/posts" className="text-neutral-600 hover:underline">
              ← 内容列表
            </Link>
          </div>
        </header>

        <ImportForm />

        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => {
            const href = f.key === "ALL" ? "/group-report" : `/group-report?status=${f.key}`;
            const active = (status ?? "ALL") === f.key;
            return (
              <Link
                key={f.key}
                href={href}
                className={`rounded-full px-3 py-1 text-sm ${
                  active
                    ? "bg-neutral-900 text-white"
                    : "border border-neutral-200 bg-white text-neutral-600"
                }`}
              >
                {f.label}
              </Link>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          {reports.length === 0 ? (
            <p className="p-8 text-center text-sm text-neutral-400">还没有群报，先导入一段群聊</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-2 font-medium">状态</th>
                  <th className="px-4 py-2 font-medium">标题</th>
                  <th className="px-4 py-2 font-medium">图片</th>
                  <th className="px-4 py-2 font-medium">创建时间</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => {
                  const draft = (r.draftJson as { draft?: GroupReportDraft } | null)?.draft;
                  return (
                    <tr key={r.id.toString()} className="border-t border-neutral-100">
                      <td className="px-4 py-3">
                        <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[r.status]}`}>
                          {STATUS_LABEL[r.status]}
                        </span>
                        {r.errorCode && (
                          <span className="ml-1 text-xs text-red-400">{r.errorCode}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-neutral-800">
                        {draft?.title ?? <span className="text-neutral-400">待理解</span>}
                      </td>
                      <td className="px-4 py-3 text-neutral-500">{r._count.images}</td>
                      <td className="px-4 py-3 text-neutral-500">{r.createdAt.toLocaleString()}</td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/group-report/${r.id}`}
                          className="text-neutral-900 hover:underline"
                        >
                          查看
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </main>
  );
}
