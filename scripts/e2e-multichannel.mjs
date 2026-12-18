// E2E M4-W1 multi-channel: bind a (second) channel, list channels, publish a
// post targeted at that specific channel.
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 node scripts/e2e-multichannel.mjs
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, CHAT = process.env.TG_CHAT, UID = process.env.TG_UID;
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v, (key, val) => typeof val === "bigint" ? String(val) : val));

// forge login
const f = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join("\n");
const sec = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", sec).update(dcs).digest("hex");
const cookie = (await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...f, hash })}`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

// 1. bind a new channel
const bind = await fetch(`${BASE}/api/channels`, { method: "POST", headers: H, body: JSON.stringify({ label: "M4测试频道", token: TOK, chatId: CHAT }) }).then((r) => r.json());
log("[1 bind channel]", bind);
const channelId = bind.id;

// 2. list channels
const list = await fetch(`${BASE}/api/channels`, { headers: H }).then((r) => r.json());
log("[2 list channels]", list.channels?.map((c) => ({ id: c.id, label: c.label, title: c.channelTitle })));

// 3. create a post targeted at the new channel + publish
const pid = (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json())).id;
await fetch(`${BASE}/api/posts/${pid}`, { method: "PUT", headers: H, body: JSON.stringify({
  contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "M4 多频道发布 📺 指定目标频道发送" }] }] },
  mediaJson: [],
  channelId,
}) });
const pub = await fetch(`${BASE}/api/posts/${pid}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[3 publish post=#${pid} -> channel #${channelId}]`, pub);

// 4. verify DB: post.channelId set + PUBLISHED
const prisma = new PrismaClient();
const post = await prisma.post.findUnique({ where: { id: BigInt(pid) }, include: { channel: true, logs: { orderBy: { createdAt: "desc" }, take: 1 } } });
log("[4 db]", { status: post.status, channelId: post.channelId, channelLabel: post.channel?.label, msgIds: post.telegramMessageIds.map(String), lastLog: post.logs[0]?.action + "/" + post.logs[0]?.outcome });
await prisma.$disconnect();
