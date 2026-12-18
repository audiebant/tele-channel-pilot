import { redirect } from "next/navigation";
import Link from "next/link";
import { currentUser, clearSessionCookie } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import type { PostStatus } from "@prisma/client";
import { ChannelFilter } from "@/components/ChannelFilter";
import { ImportChannelPosts } from "@/components/ImportChannelPosts";
import { formatInAppZ } from "@/lib/time";

const FILTERS: { key: PostStatus | "ALL"; label: string }[] = [
  { key: "ALL", label: "全部" },
  { key: "DRAFT", label: "草稿" },
  { key: "SCHEDULED", label: "已排期" },
  { key: "PUBLISHED", label: "已发布" },
  { key: "FAILED", label: "失败" },
];

const STATUS_STYLE: Record<PostStatus, string> = {
  DRAFT: "bg-neutral-100 text-neutral-600",
  SCHEDULED: "bg-blue-100 text-blue-700",
  PUBLISHED: "bg-green-100 text-green-700",
  SENDING: "bg-yellow-100 text-yellow-700",
  FAILED: "bg-red-100 text-red-700",
};

const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };

async function newPost() {
  "use server";
  const user = await currentUser();
  if (!user) return;
  const post = await prisma.post.create({
    data: {
      authorId: BigInt(user.sub),
      contentJson: EMPTY_DOC,
      mediaJson: [],
      status: "DRAFT",
    },
  });
  redirect(`/posts/${post.id}/edit`);
}

async function logout() {
  "use server";
  await clearSessionCookie();
  redirect("/login");
}

export default async function PostsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; channel?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");

  const { status, channel } = await searchParams;
  const channelId = channel ? Number(channel) : null;

  const [posts, channels] = await Promise.all([
    prisma.post.findMany({
      where: {
        deletedAt: null,
        ...(user.role !== "ADMIN" ? { authorId: BigInt(user.sub) } : {}),
        ...(status ? { status: status as PostStatus } : {}),
        ...(channelId ? { channelId } : {}),
      },
      orderBy: { createdAt: "desc" },
      include: {
        author: { select: { name: true } },
        channel: { select: { label: true } },
      },
      take: 100,
    }),
    prisma.botConfig.findMany({
      select: { id: true, label: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  // Status filter links preserve the active channel (and vice-versa).
  // A server component renders per request: "now" is the request, which is exactly what "due" means.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const filterHref = (s: string) => {
    const p = new URLSearchParams();
    if (s !== "ALL") p.set("status", s);
    if (channelId) p.set("channel", String(channelId));
    const qs = p.toString();
    return qs ? `/posts?${qs}` : "/posts";
  };

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <header className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-900">内容列表</h1>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-neutral-500">{user.name}</span>
            {user.role === "ADMIN" && (
              <>
                <Link href="/settings/channels" className="text-neutral-600 hover:underline">
                  频道
                </Link>
                <Link href="/settings/users" className="text-neutral-600 hover:underline">
                  用户
                </Link>
              </>
            )}
            <form action={logout}>
              <button type="submit" className="text-neutral-500 hover:underline">
                退出
              </button>
            </form>
          </div>
        </header>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={filterHref(f.key)}
              className={`rounded-full px-3 py-1 text-sm ${
                (status ?? "ALL") === f.key
                  ? "bg-neutral-900 text-white"
                  : "bg-white text-neutral-600 border border-neutral-200"
              }`}
            >
              {f.label}
            </Link>
          ))}
          <ChannelFilter channels={channels} current={channelId} status={status ?? null} />
          <form action={newPost} className="ml-auto">
            <button
              type="submit"
              className="rounded-lg bg-neutral-900 px-4 py-1.5 text-sm font-medium text-white"
            >
              + 新建草稿
            </button>
          </form>
          <ImportChannelPosts channels={channels} current={channelId} />
          <Link href="/group-report" className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-600">
            群报
          </Link>
          <Link href="/templates" className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-600">
            模板
          </Link>
          <Link href="/stats" className="rounded-lg border border-neutral-200 px-3 py-1.5 text-sm text-neutral-600">
            统计
          </Link>
        </div>

        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white">
          {posts.length === 0 ? (
            <p className="p-8 text-center text-sm text-neutral-400">暂无内容</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                <tr>
                  <th className="px-4 py-2 font-medium">状态</th>
                  <th className="px-4 py-2 font-medium">频道</th>
                  <th className="px-4 py-2 font-medium">作者</th>
                  <th className="px-4 py-2 font-medium">排期</th>
                  <th className="px-4 py-2 font-medium">更新时间</th>
                  <th className="px-4 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {posts.map((p) => (
                  <tr key={p.id.toString()} className="border-t border-neutral-100">
                    <td className="px-4 py-3">
                      <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[p.status]}`}>
                        {p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-neutral-600">
                      {p.channel?.label ?? <span className="text-neutral-400">未选择</span>}
                    </td>
                    <td className="px-4 py-3 text-neutral-600">{p.author.name}</td>
                    <td className="px-4 py-3 text-neutral-600">
                      {p.scheduledAt ? (
                        // Due but not sent yet: the cron runs every minute, a stuck row stays amber.
                        <span className={p.status === "SCHEDULED" && p.scheduledAt.getTime() < now ? "text-amber-600" : ""}>
                          {formatInAppZ(p.scheduledAt)}
                        </span>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-neutral-500">{formatInAppZ(p.updatedAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/posts/${p.id}/edit`} className="text-neutral-900 hover:underline">
                        编辑
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </main>
  );
}
