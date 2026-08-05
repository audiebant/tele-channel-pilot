import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

export default async function HistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const post = await prisma.post.findUnique({
    where: { id: BigInt(id) },
    include: { logs: { orderBy: { createdAt: "desc" }, take: 100 } },
  });
  if (!post || post.deletedAt) redirect("/posts");
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) redirect("/posts");

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <a href={`/posts/${id}/edit`} className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回编辑
        </a>
        <h1 className="mt-2 mb-6 text-2xl font-semibold text-neutral-900">
          发布历史 <span className="text-base font-normal text-neutral-400">#{id}</span>
        </h1>

        {post.logs.length === 0 ? (
          <p className="text-sm text-neutral-400">暂无记录</p>
        ) : (
          <ul className="space-y-2">
            {post.logs.map((l) => (
              <li
                key={l.id.toString()}
                className="rounded-xl border border-neutral-200 bg-white p-4 text-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-neutral-900">{l.action}</span>
                  <span
                    className={
                      l.outcome === "SUCCESS"
                        ? "text-xs text-green-600"
                        : "text-xs text-red-600"
                    }
                  >
                    {l.outcome}
                  </span>
                </div>
                {l.errorMessage && (
                  <p className="mt-1 text-neutral-700">{l.errorMessage}</p>
                )}
                {l.rawError && (
                  <p className="mt-0.5 font-mono text-xs text-neutral-400">{l.rawError}</p>
                )}
                <p className="mt-1 text-xs text-neutral-400">{l.createdAt.toLocaleString()}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
