import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { appTz, formatInAppZ } from "@/lib/time";
import { SourcesManager } from "../sources-manager";

export default async function SourcesPage() {
  if (!(await requireAdmin())) redirect("/posts");

  const [rows, channels] = await Promise.all([
    prisma.sourceConfig.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.botConfig.findMany({ select: { id: true, label: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const sources = rows.map((r) => ({
    id: r.id.toString(),
    label: r.label,
    source: r.source,
    chatId: r.chatId,
    groupTitle: r.groupTitle,
    enabled: r.enabled,
    autoEnabled: r.autoEnabled,
    generateAt: r.generateAt,
    publishChannelId: r.publishChannelId,
    registeredAt: r.registeredAt ? formatInAppZ(r.registeredAt) : null,
    lastError: r.lastError,
  }));

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-900">采集来源</h1>
          <Link href="/group-report" className="text-sm text-neutral-600 hover:underline">
            ← 群报列表
          </Link>
        </header>

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-700">
          <p className="font-medium">使用前提（Telegram 硬约束）</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-4">
            <li>Bot 必须已加入目标群（群成员身份 ≠ 频道发布身份，凭据与频道绑定完全独立）。</li>
            <li>群主需在 @BotFather 用 /setprivacy 关闭该 Bot 的隐私模式，否则收不到普通成员消息。</li>
            <li>Bot API 读不到历史消息——只能采集入群之后的新消息。</li>
            <li>注册 webhook 需要公网 HTTPS 地址（NEXT_PUBLIC_APP_URL），本地开发无法注册。</li>
          </ol>
        </div>

        <SourcesManager sources={sources} channels={channels} tz={appTz()} />
      </div>
    </main>
  );
}
