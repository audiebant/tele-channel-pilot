import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { PromptStudio } from "../prompt-studio";

export default async function PromptVersionsPage() {
  if (!(await requireAdmin())) redirect("/posts");

  const rows = await prisma.groupPromptVersion.findMany({
    orderBy: [{ kind: "asc" }, { version: "desc" }],
  });
  const versions = rows.map((r) => ({
    id: r.id.toString(),
    kind: r.kind as "analysis" | "image",
    version: r.version,
    prompt: r.prompt,
    params: r.params as Record<string, unknown>,
    active: r.active,
    note: r.note,
    createdAt: r.createdAt.toLocaleString(),
  }));

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-900">Prompt 版本</h1>
          <Link href="/group-report" className="text-sm text-neutral-600 hover:underline">
            ← 群报列表
          </Link>
        </header>
        <p className="text-xs text-neutral-400">
          保存即产生新版本并立即生效；历史版本永不删除，点击「启用」即可回滚。模板中{"{imagePrompt}"}会被替换为该次生成的生图提示词。
        </p>
        <PromptStudio versions={versions} />
      </div>
    </main>
  );
}
