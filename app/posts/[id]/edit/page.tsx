import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { EditClient } from "@/components/EditClient";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";
import type { MediaRef, ButtonDef } from "@/lib/telegram/payload";

export default async function EditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/login");

  const { id } = await params;
  const post = await prisma.post.findUnique({ where: { id: BigInt(id) } });
  if (!post || post.deletedAt) redirect("/posts");
  if (user.role !== "ADMIN" && post.authorId !== BigInt(user.sub)) redirect("/posts");

  const channels = await prisma.botConfig.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, label: true },
  });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-5xl">
        <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回列表
        </a>
        <h1 className="mt-2 mb-6 text-2xl font-semibold text-neutral-900">编辑内容</h1>
        <EditClient
          id={post.id.toString()}
          channels={channels.map((c) => ({ id: c.id, label: c.label }))}
          initialDoc={post.contentJson as unknown as TiptapDoc}
          initialMedia={post.mediaJson as unknown as MediaRef[]}
          initialButtons={post.buttonsJson as unknown as ButtonDef[][] | null}
          initialStatus={post.status}
          initialScheduledAt={post.scheduledAt?.toISOString() ?? null}
          initialChannelId={post.channelId}
          initialUpdatedAt={post.updatedAt.toISOString()}
        />
      </div>
    </main>
  );
}
