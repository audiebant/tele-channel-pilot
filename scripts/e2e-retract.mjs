// E2E: retract a published post (deleteMessage). Picks the latest PUBLISHED post.
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 node scripts/e2e-retract.mjs
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, UID = process.env.TG_UID;
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v, (key, val) => typeof val === "bigint" ? String(val) : val));

// find a published post with a message id
const prisma = new PrismaClient();
const post = await prisma.post.findFirst({ where: { status: "PUBLISHED", telegramMessageIds: { isEmpty: false }, deletedAt: null }, orderBy: { publishedAt: "desc" } });
await prisma.$disconnect();
if (!post) { console.log("no published post to retract"); process.exit(0); }
log("[target]", { id: String(post.id), msgIds: post.telegramMessageIds.map(String) });

// forge login
const fields = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
const secret = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", secret).update(dcs).digest("hex");
const cookie = (await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...fields, hash })}`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

const r = await fetch(`${BASE}/api/posts/${post.id}/retract`, { method: "POST", headers: H }).then((x) => x.json());
log("[retract]", r);

const p2 = new PrismaClient();
const after = await p2.post.findUnique({ where: { id: post.id } });
log("[db after]", { status: after.status, msgIds: after.telegramMessageIds.map(String) });
await p2.$disconnect();
