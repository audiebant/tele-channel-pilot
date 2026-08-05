// Full publish e2e through the real HTTP routes.
// Authenticates by forging a valid Telegram Login hash (we hold the bot token),
// so it exercises /api/auth/login → bootstrap admin → cookie, then bind,
// create/edit/publish (text + image), and a deliberate failure path.
//
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 node scripts/e2e-run.mjs
import { createHmac } from "node:crypto";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN;
const CHAT = process.env.TG_CHAT;
const UID = process.env.TG_UID;
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v));

// 1. forge a valid Telegram login hash for the bootstrap admin id
const fields = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
const secret = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", secret).update(dcs).digest("hex");
const loginUrl = `${BASE}/api/auth/login?${new URLSearchParams({ ...fields, hash })}`;
const lr = await fetch(loginUrl, { redirect: "manual" });
const setCookie = lr.headers.get("set-cookie");
const cookie = setCookie ? setCookie.split(";")[0] : null;
log("[1 login]    status=" + lr.status, " cookie=" + (cookie ? "set" : "MISSING"));
if (!cookie) { console.error("no cookie, aborting"); process.exit(1); }

const H = { Cookie: cookie, "Content-Type": "application/json" };

// 2. bind bot + channel (validates getMe/getChat, encrypts token, stores)
const bind = await fetch(`${BASE}/api/bot-config`, { method: "POST", headers: H, body: JSON.stringify({ token: TOK, chatId: CHAT }) }).then((r) => r.json());
log("[2 bind]     ", bind);

// 3. text post
const c1 = await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json());
const pid = c1.id;
await fetch(`${BASE}/api/posts/${pid}`, { method: "PUT", headers: H, body: JSON.stringify({ contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "E2E 纯文本消息 🔥 加粗+斜体", marks: [{ type: "bold" }, { type: "italic" }] }] }] }, mediaJson: [] }) });
const pub1 = await fetch(`${BASE}/api/posts/${pid}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[3 publish text   post=#${pid}]`, pub1);

// 4. image post: upload a tiny PNG to MinIO, then publish as sendPhoto
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const fd = new FormData();
fd.append("file", new Blob([png], { type: "image/png" }), "test.png");
const up = await fetch(`${BASE}/api/media/upload`, { method: "POST", headers: { Cookie: cookie }, body: fd }).then((r) => r.json());
log("[4 upload]   ", up);
const c2 = await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json());
const pid2 = c2.id;
await fetch(`${BASE}/api/posts/${pid2}`, { method: "PUT", headers: H, body: JSON.stringify({ contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "E2E 图片说明 caption（含 <标签> 转义测试）" }] }] }, mediaJson: [{ key: up.key, type: "image" }] }) });
const pub2 = await fetch(`${BASE}/api/posts/${pid2}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[5 publish image post=#${pid2}]`, pub2);

// 5. failure path: rebind to an invalid chat, then publish -> mapped error
const badBind = await fetch(`${BASE}/api/bot-config`, { method: "POST", headers: H, body: JSON.stringify({ token: TOK, chatId: "-1000000000000" }) }).then((r) => r.json());
log("[6 bind invalid chat]", badBind);
const pubFail = await fetch(`${BASE}/api/posts/${pid}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log("[7 publish to invalid]", pubFail);

// restore correct binding so the system is left usable
const restore = await fetch(`${BASE}/api/bot-config`, { method: "POST", headers: H, body: JSON.stringify({ token: TOK, chatId: CHAT }) }).then((r) => r.json());
log("[8 restore binding]  ", restore);

console.log("\n→ Verify DB state with: node scripts/e2e-verify-db.mjs");
