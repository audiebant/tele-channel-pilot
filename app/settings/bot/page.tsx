import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/prisma";
import { BotConfigForm } from "./BotConfigForm";
import type { BotVerified } from "@prisma/client";

export default async function BotSettingsPage() {
  const admin = await requireAdmin();
  if (!admin) redirect("/posts");

  const cfg = await prisma.botConfig.findUnique({ where: { id: 1 } });

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <header className="mb-6">
          <a href="/posts" className="text-sm text-neutral-500 hover:text-neutral-800">
            ← 返回
          </a>
          <h1 className="mt-2 text-2xl font-semibold text-neutral-900">Bot 与频道绑定</h1>
        </header>

        <BotConfigForm
          initial={
            cfg
              ? {
                  chatId: cfg.chatId,
                  channelTitle: cfg.channelTitle,
                  chatType: cfg.chatType,
                  memberCount: cfg.memberCount,
                  verifiedStatus: cfg.verifiedStatus as BotVerified,
                  lastError: cfg.lastError,
                }
              : null
          }
          botUsername={process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME ?? ""}
        />
      </div>
    </main>
  );
}
