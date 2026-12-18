import { redirect } from "next/navigation";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { appTz, formatInAppZ } from "@/lib/time";
import { collectionHint, poolHealth } from "@/lib/group-report/source-health";
import { SourcesManager } from "../sources-manager";

export default async function SourcesPage() {
  if (!(await requireAdmin())) redirect("/posts");

  const [rows, channels] = await Promise.all([
    prisma.sourceConfig.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.botConfig.findMany({ select: { id: true, label: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const sources = await Promise.all(
    rows.map(async (r) => {
      const pool = await poolHealth(r.id);
      return {
        id: r.id.toString(),
        label: r.label,
        source: r.source,
        chatId: r.chatId,
        groupTitle: r.groupTitle,
        enabled: r.enabled,
        autoEnabled: r.autoEnabled,
        autoPublish: r.autoPublish,
        generateAt: r.generateAt,
        publishChannelId: r.publishChannelId,
        registeredAt: r.registeredAt ? formatInAppZ(r.registeredAt) : null,
        lastError: r.lastError,
        lastReceivedAt: pool.lastReceivedAt ? formatInAppZ(pool.lastReceivedAt) : null,
        poolTotal: pool.total,
        poolWindow: pool.windowSize,
        poolOrdinary: pool.ordinary,
        hint: collectionHint({ registeredAt: r.registeredAt, pool }),
      };
    }),
  );

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-neutral-900">采集来源</h1>
          <Link href="/group-report" className="text-sm text-neutral-600 hover:underline">
            ← 群报列表
          </Link>
        </header>

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-700">
          <p className="font-medium">使用前提（Telegram 硬约束）</p>
          <ol className="mt-1 list-decimal space-y-1 pl-4">
            <li>Bot 以普通成员身份加入目标群（群成员身份 ≠ 频道发布身份，凭据与频道绑定完全独立）。</li>
            <li>
              <span className="font-medium">入群前</span>先在 @BotFather 用 <code>/setprivacy</code> 关闭该 Bot
              的隐私模式——它只对之后加入的群生效；已经入群的 Bot，关掉后要把它踢出群再重新拉入。否则 Bot
              只能收到命令、@Bot 和回复 Bot 的消息，日报会漏掉绝大多数聊天。
            </li>
            <li>
              备选：把 Bot 设为群管理员也能收到全部消息（Telegram 官方 FAQ），但那要授予采集凭据本不需要的权限，不作为默认做法。
            </li>
            <li>Bot API 读不到历史消息——只能采集 Bot 入群之后的新消息；更早的记录可以到 <Link href="/group-report#import" className="underline">手动导入</Link>。</li>
            <li>注册 webhook 需要公网 HTTPS 地址（NEXT_PUBLIC_APP_URL），本地开发无法注册。</li>
          </ol>
        </div>

        <SourcesManager sources={sources} channels={channels} tz={appTz()} />
      </div>
    </main>
  );
}
