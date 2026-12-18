// E2E: channel filter + in-place editMessageText.
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 node scripts/e2e-channel-edit.mjs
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

const ch = await prisma.botConfig.findFirst({ orderBy: { id: "asc" } });
const channelId = ch.id;
log("[channel]", { id: channelId, label: ch.label });

// 1. filter sanity: API ?channel count == DB count for that channel
const dbCount = await prisma.post.count({ where: { channelId, deletedAt: null } });
const apiList = await fetch(`${BASE}/api/posts?channel=${channelId}`, { headers: H }).then((r) => r.json());
log("[filter]", { api: apiList.posts.length, db: dbCount, match: apiList.posts.length === dbCount });

// 2. create + publish a text post to this channel
const pid = (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json())).id;
await fetch(`${BASE}/api/posts/${pid}`, {
  method: "PUT", headers: H,
  body: JSON.stringify({ contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "原地修改前 A" }] }] }, mediaJson: [], channelId }),
});
const pub = await fetch(`${BASE}/api/posts/${pid}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[publish post=#${pid}]`, pub);
const M = pub.messageIds[0];

// 3. edit the content
await fetch(`${BASE}/api/posts/${pid}`, {
  method: "PUT", headers: H,
  body: JSON.stringify({ contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "原地修改后 B ✏️（message_id 应不变）" }] }] }, mediaJson: [], channelId }),
});

// 4. in-place edit
const edit = await fetch(`${BASE}/api/posts/${pid}/edit-message`, { method: "POST", headers: H }).then((r) => r.json());
log("[edit-message]", edit);

// 5. verify messageId unchanged + PostLog EDIT
const post = await prisma.post.findUnique({
  where: { id: BigInt(pid) },
  include: { logs: { orderBy: { createdAt: "desc" }, take: 3 } },
});
log("[verify]", { msgIdUnchanged: post.telegramMessageIds.length === 1 && String(post.telegramMessageIds[0]) === String(M), msgIds: post.telegramMessageIds.map(String), status: post.status, logs: post.logs.map((l) => l.action + "/" + l.outcome) });

await prisma.$disconnect();
