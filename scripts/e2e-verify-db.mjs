// Prints recent posts + their logs + BotConfig, to confirm the e2e wrote the
// expected state. (Run with the dev server NOT required; reads Postgres directly.)
import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

const posts = await prisma.post.findMany({
  orderBy: { createdAt: "desc" },
  take: 5,
  include: { logs: { orderBy: { createdAt: "desc" }, take: 5 } },
});
for (const p of posts) {
  console.log(`Post #${p.id}  status=${p.status}  msgIds=${p.telegramMessageIds.join(",") || "-"}  attempts=${p.attempts}  publishedAt=${p.publishedAt ?? "-"}`);
  for (const l of p.logs) {
    console.log(`    log ${l.action} ${l.outcome}${l.errorMessage ? "  " + l.errorMessage : ""}${l.rawError ? "  [raw: " + l.rawError + "]" : ""}`);
  }
}
const cfg = await prisma.botConfig.findUnique({ where: { id: 1 } });
console.log("\nBotConfig:", cfg ? { chatId: cfg.chatId, title: cfg.channelTitle, status: cfg.verifiedStatus, lastError: cfg.lastError, memberCount: cfg.memberCount } : "(none)");
await prisma.$disconnect();
