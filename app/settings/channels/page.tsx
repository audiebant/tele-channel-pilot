import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { ChannelsForm } from "./ChannelsForm";

async function deleteChannel(id: number) {
  "use server";
  const admin = await requireAdmin();
  if (!admin) return;
  await prisma.post.updateMany({ where: { channelId: id }, data: { channelId: null } });
  await prisma.botConfig.delete({ where: { id } }).catch(() => {});
  revalidatePath("/settings/channels");
}

export default async function ChannelsPage() {
  const admin = await requireAdmin();
  if (!admin) redirect("/posts");

  const channels = await prisma.botConfig.findMany({ orderBy: { createdAt: "asc" } });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回
        </a>
        <h1 className="mt-2 mb-6 text-2xl font-semibold text-neutral-900">频道绑定</h1>

        <ChannelsForm botUsername={process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ?? ""} />

        <section className="mt-8 space-y-3">
          <h2 className="text-sm font-semibold text-neutral-700">已绑定频道</h2>
          {channels.length === 0 ? (
            <p className="text-sm text-neutral-400">尚未绑定任何频道</p>
          ) : (
            channels.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between rounded-2xl border border-neutral-200 bg-white p-4"
              >
                <div className="text-sm">
                  <div className="font-medium text-neutral-900">
                    {c.label}
                    {c.verifiedStatus === "INVALID" && (
                      <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-700">
                        失效
                      </span>
                    )}
                  </div>
                  <div className="text-neutral-500">
                    {c.channelTitle ?? "（无标题）"} · {c.chatId} · {c.memberCount ?? "?"} 成员
                  </div>
                  {c.lastError && <div className="text-xs text-red-600">{c.lastError}</div>}
                </div>
                <form action={deleteChannel.bind(null, c.id)}>
                  <button type="submit" className="text-xs text-red-600 hover:underline">
                    删除
                  </button>
                </form>
              </div>
            ))
          )}
        </section>
      </div>
    </main>
  );
}
