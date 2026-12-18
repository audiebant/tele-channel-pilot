// E2E Wave 2: scheduling + cron worker. Schedules a post due "now", triggers the
// cron endpoint (with secret), and verifies it publishes. Also checks the secret guard.
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 CRON_SECRET=change-me node scripts/e2e-cron.mjs
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, CHAT = process.env.TG_CHAT, UID = process.env.TG_UID;
const CRON = process.env.CRON_SECRET;
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v));

// forge login
const fields = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
const secret = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", secret).update(dcs).digest("hex");
const cookie = (await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...fields, hash })}`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

// ensure bound
await fetch(`${BASE}/api/bot-config`, { method: "POST", headers: H, body: JSON.stringify({ token: TOK, chatId: CHAT }) });

// secret guard (no secret -> 403)
const guard = await fetch(`${BASE}/api/cron/publish-due-posts`, { method: "POST" });
log("[guard no secret]", `status=${guard.status} (expect 403)`);

// create + content + schedule (due 1s ago)
const pid = (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json())).id;
await fetch(`${BASE}/api/posts/${pid}`, { method: "PUT", headers: H, body: JSON.stringify({
  contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "E2E 定时发布 ⏰ 由 cron 发送" }] }] },
  mediaJson: [],
}) });
const due = new Date(Date.now() - 1000).toISOString();
const sched = await fetch(`${BASE}/api/posts/${pid}/schedule`, { method: "POST", headers: H, body: JSON.stringify({ scheduledAt: due }) }).then((r) => r.json());
log(`[schedule post=#${pid}]`, sched);

// trigger cron
const cron = await fetch(`${BASE}/api/cron/publish-due-posts`, { method: "POST", headers: { "x-cron-secret": CRON } }).then((r) => r.json());
log("[cron run]    ", cron);

// verify DB
const prisma = new PrismaClient();
const post = await prisma.post.findUnique({ where: { id: BigInt(pid) } });
log("[db result]   ", { status: post.status, msgIds: post.telegramMessageIds.map(String), scheduledAt: post.scheduledAt });
await prisma.$disconnect();
