// Focused: publish a REAL 512x512 PNG (gradient) to validate the sendPhoto path.
//   TG_TOKEN=... TG_CHAT=... TG_UID=999999999 node scripts/e2e-image.mjs
import { createHmac } from "node:crypto";
import { deflateSync, crc32 } from "node:zlib";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, CHAT = process.env.TG_CHAT, UID = process.env.TG_UID;
const log = (k, v) => console.log(k, typeof v === "string" ? v : JSON.stringify(v));

// build a valid 512x512 RGB PNG (gradient, real content — Telegram accepts it)
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])) >>> 0, 0);
  return Buffer.concat([len, t, data, crc]);
}
function buildPng(w, h) {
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
      raw[o] = (x * 255 / w) | 0; raw[o + 1] = (y * 255 / h) | 0; raw[o + 2] = 128;
    }
  }
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const png = buildPng(512, 512);
log("[png]        ", `${png.length} bytes, 512x512 gradient`);

// forge login
const fields = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
const secret = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", secret).update(dcs).digest("hex");
const lr = await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...fields, hash })}`, { redirect: "manual" });
const cookie = lr.headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

// ensure bound to the real channel
await fetch(`${BASE}/api/bot-config`, { method: "POST", headers: H, body: JSON.stringify({ token: TOK, chatId: CHAT }) }).then((r) => r.json());

// upload real image
const fd = new FormData();
fd.append("file", new Blob([png], { type: "image/png" }), "gradient.png");
const up = await fetch(`${BASE}/api/media/upload`, { method: "POST", headers: { Cookie: cookie }, body: fd }).then((r) => r.json());
log("[upload]     ", up);

// create + set + publish
const pid = (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: "{}" }).then((r) => r.json())).id;
await fetch(`${BASE}/api/posts/${pid}`, { method: "PUT", headers: H, body: JSON.stringify({ contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "E2E 真实图片发布 ✅" }] }] }, mediaJson: [{ key: up.key, type: "image" }] }) });
const pub = await fetch(`${BASE}/api/posts/${pid}/publish`, { method: "POST", headers: H }).then((r) => r.json());
log(`[publish img post=#${pid}]`, pub);
