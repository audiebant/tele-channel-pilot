// E2E Wave 1: album (sendMediaGroup, 2 images) and text+inline-buttons (sendMessage
// with reply_markup). Posts real messages to the channel.
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 node scripts/e2e-album-buttons.mjs
import { createHmac } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, CHAT = process.env.TG_CHAT, UID = process.env.TG_UID;
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v));

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0, 0);
  return Buffer.concat([len, t, data, crc]);
}
function buildPng(w, h, r, g, b) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const rowLen = 1 + w * 3;
  const raw = Buffer.alloc(rowLen * h);
  for (let y = 0; y < h; y++) {
    raw[y * rowLen] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * rowLen + 1 + x * 3;
      raw[o] = (x * 255 / w * r) | 0; raw[o + 1] = (y * 255 / h * g) | 0; raw[o + 2] = b;
    }
  }
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// forge login
const fields = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
const secret = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", secret).update(dcs).digest("hex");
const lr = await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...fields, hash })}`, { redirect: "manual" });
const cookie = lr.headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

// ensure bound
await fetch(`${BASE}/api/bot-config`, { method: "POST", headers: H, body: JSON.stringify({ token: TOK, chatId: CHAT }) });

// upload 2 distinct images
const upload = async (buf, name) => {
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: "image/png" }), name);
  const r = await fetch(`${BASE}/api/media/upload`, { method: "POST", headers: { Cookie: cookie }, body: fd }).then((x) => x.json());
  return r.key;
};
const k1 = await upload(buildPng(512, 512, 1, 0.3, 60), "a.png");
const k2 = await upload(buildPng(512, 512, 0.2, 1, 200), "b.png");
log("[upload]     ", { k1, k2 });

// 1. ALBUM: 2 images + caption -> sendMediaGroup
const p1 = (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json())).id;
await fetch(`${BASE}/api/posts/${p1}`, { method: "PUT", headers: H, body: JSON.stringify({
  contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "E2E 相册测试：两张图 🖼️" }] }] },
  mediaJson: [{ key: k1, type: "image" }, { key: k2, type: "image" }],
}) });
const r1 = await fetch(`${BASE}/api/posts/${p1}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[album   post=#${p1}]`, r1);

// 2. BUTTONS: text + inline_keyboard -> sendMessage with reply_markup
const p2 = (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json())).id;
await fetch(`${BASE}/api/posts/${p2}`, { method: "PUT", headers: H, body: JSON.stringify({
  contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "E2E 按钮测试 👇 点击下方按钮", marks: [{ type: "bold" }] }] }] },
  buttonsJson: [
    [{ text: "Google", url: "https://google.com" }, { text: "Telegram", url: "https://t.me" }],
    [{ text: "第二行", url: "https://example.com" }],
  ],
}) });
const r2 = await fetch(`${BASE}/api/posts/${p2}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[buttons post=#${p2}]`, r2);
