import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { currentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { tiptapToPlainText, type TiptapDoc } from "@/lib/telegram/html-serializer";
import type { Prisma } from "@prisma/client";

async function createFromTemplate(id: string) {
  "use server";
  const user = await currentUser();
  if (!user) return;
  const tpl = await prisma.template.findUnique({ where: { id: BigInt(id) } });
  if (!tpl) return;
  if (user.role !== "ADMIN" && tpl.authorId !== BigInt(user.sub)) return;
  const post = await prisma.post.create({
    data: {
      authorId: BigInt(user.sub),
      contentJson: tpl.contentJson as unknown as Prisma.InputJsonValue,
      mediaJson: tpl.mediaJson as unknown as Prisma.InputJsonValue,
      buttonsJson: tpl.buttonsJson as unknown as Prisma.InputJsonValue,
      status: "DRAFT",
    },
  });
  redirect(`/posts/${post.id}/edit`);
}

async function deleteTemplate(id: string) {
  "use server";
  const user = await currentUser();
  if (!user) return;
  const tpl = await prisma.template.findUnique({ where: { id: BigInt(id) } });
  if (!tpl) return;
  if (user.role !== "ADMIN" && tpl.authorId !== BigInt(user.sub)) return;
  await prisma.template.delete({ where: { id: BigInt(id) } });
  revalidatePath("/templates");
}

export default async function TemplatesPage() {
  const user = await currentUser();
  if (!user) redirect("/login");

  const templates = await prisma.template.findMany({
    where: user.role === "ADMIN" ? {} : { authorId: BigInt(user.sub) },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-3xl">
        <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
          ← 返回列表
        </a>
        <h1 className="mt-2 mb-2 text-2xl font-semibold text-neutral-900">草稿模板</h1>
        <p className="mb-6 text-sm text-neutral-500">
          在编辑页用「存为模板」保存当前内容；此处可从模板新建草稿。
        </p>

        {templates.length === 0 ? (
          <p className="text-sm text-neutral-400">暂无模板</p>
        ) : (
          <ul className="space-y-2">
            {templates.map((t) => (
              <li
                key={t.id.toString()}
                className="flex items-center justify-between rounded-2xl border border-neutral-200 bg-white p-4"
              >
                <div className="min-w-0">
                  <div className="font-medium text-neutral-900">{t.label}</div>
                  <div className="truncate text-sm text-neutral-500">
                    {tiptapToPlainText(t.contentJson as unknown as TiptapDoc).slice(0, 100) || "（空文本）"}
                  </div>
                  <div className="text-xs text-neutral-400">
                    {(t.mediaJson as unknown[])?.length ?? 0} 个媒体 · {t.updatedAt.toLocaleString()}
                  </div>
                </div>
                <div className="flex shrink-0 gap-3 text-sm">
                  <form action={createFromTemplate.bind(null, t.id.toString())}>
                    <button type="submit" className="text-neutral-900 hover:underline">
                      新建草稿
                    </button>
                  </form>
                  <form action={deleteTemplate.bind(null, t.id.toString())}>
                    <button type="submit" className="text-red-600 hover:underline">
                      删除
                    </button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
