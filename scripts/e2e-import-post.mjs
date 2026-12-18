// E2E: claim ("import") channel posts that already exist on Telegram but have
// no Post row — POST /api/posts/import.
//
// Prerequisite: in the Telegram app open a post of the target channel →
// Forward → the publishing bot (press Start once first). Several posts may be
// forwarded before one run; TG_CHANNEL_ID picks which binding's bot is read
// (every channel bound to that bot is imported).
//
//   TG_TOKEN=... TG_UID=999999999 [TG_CHANNEL_ID=<BotConfig.id>] \
//     node scripts/e2e-import-post.mjs
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, UID = process.env.TG_UID;
const prisma = new PrismaClient();
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v, (_k, x) => typeof x === "bigint" ? String(x) : x));

// forge login
const f = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join("\n");
const sec = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", sec).update(dcs).digest("hex");
const cookie = (await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...f, hash })}`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

const ch = process.env.TG_CHANNEL_ID
  ? await prisma.botConfig.findUnique({ where: { id: Number(process.env.TG_CHANNEL_ID) } })
  : await prisma.botConfig.findFirst({ orderBy: { id: "asc" } });
if (!ch) throw new Error("channel binding not found");
log("[channel]", { id: ch.id, label: ch.label, chatId: ch.chatId });

// 1. claim whatever was forwarded to this binding's bot (all of its channels)
const res = await fetch(`${BASE}/api/posts/import`, {
  method: "POST", headers: H, body: JSON.stringify({ channelId: ch.id }),
});
const report = await res.json();
log(`[import http=${res.status}]`, report);
if (!res.ok) process.exit(1);

// 2. verify each claimed post: PUBLISHED, bound to the channel, media readable,
//    and its history opened by an IMPORT row (a `note` means that row failed)
for (const p of report.imported ?? []) {
  const post = await prisma.post.findUnique({ where: { id: BigInt(p.id) } });
  const media = post.mediaJson ?? [];
  const mediaOk = [];
  for (const m of media) {
    const r = await fetch(`${BASE}/api/media/file?key=${encodeURIComponent(m.key)}`, { headers: H });
    mediaOk.push(`${m.type}:${r.status}:${(await r.arrayBuffer()).byteLength}B`);
  }
  const history = await prisma.postLog.findMany({
    where: { postId: post.id },
    orderBy: { createdAt: "asc" },
    select: { action: true, outcome: true, errorMessage: true },
  });
  log(`[verify post=#${p.id}]`, {
    channel: p.channelId,
    msgIds: post.telegramMessageIds.map(String),
    status: post.status,
    bound: post.channelId === p.channelId,
    publishedAt: post.publishedAt?.toISOString(),
    media: mediaOk,
    textPreview: JSON.stringify(post.contentJson).slice(0, 160),
    history: history.map((l) => `${l.action} ${l.outcome}${l.errorMessage ? ` (${l.errorMessage})` : ""}`),
    importRow: history[0]?.action === "IMPORT" ? "ok" : "MISSING",
    note: p.note ?? null,
  });
  console.log(`  next: open ${BASE}/posts/${p.id}/edit, edit, click 原地更新到频道 (message_id stays ${p.messageId})`);
}

// 3. a second run finds an empty inbox: the forwards were confirmed, not re-read
const again = await fetch(`${BASE}/api/posts/import`, {
  method: "POST", headers: H, body: JSON.stringify({ channelId: ch.id }),
}).then((r) => r.json());
log("[import again]", again);

await prisma.$disconnect();
