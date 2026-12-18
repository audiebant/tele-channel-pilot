// E2E: optimistic concurrency on PUT /api/posts/:id. A save that carries the
// `updatedAt` its caller last read only lands while the row is still there — a
// stale one answers 409 and leaves the row alone. A save without `updatedAt`
// (scripts, older callers) stays unconditional.
//
//   TG_TOKEN=... TG_UID=999999999 node scripts/e2e-save-conflict.mjs
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const BASE = "http://localhost:3000";
const TOK = process.env.TG_TOKEN, UID = process.env.TG_UID;
if (!TOK || !UID) throw new Error("TG_TOKEN and TG_UID are required");
const prisma = new PrismaClient();

// forge login
const f = { id: UID, first_name: "E2E", username: "e2e_admin", auth_date: String(Math.floor(Date.now() / 1000)) };
const dcs = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join("\n");
const sec = createHmac("sha256", TOK).update("").digest();
const hash = createHmac("sha256", sec).update(dcs).digest("hex");
const cookie = (await fetch(`${BASE}/api/auth/login?${new URLSearchParams({ ...f, hash })}`, { redirect: "manual" })).headers.get("set-cookie").split(";")[0];
const H = { Cookie: cookie, "Content-Type": "application/json" };

const MARK = `e2e-save-conflict ${Date.now()}`;
const doc = (s) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `${MARK} ${s}` }] }] });
const put = async (id, body) => {
  const res = await fetch(`${BASE}/api/posts/${id}`, { method: "PUT", headers: H, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
const get = async (id) => (await fetch(`${BASE}/api/posts/${id}`, { headers: H })).json();
const text = (post) => post.contentJson?.content?.[0]?.content?.[0]?.text ?? "";

let failed = 0;
function check(name, ok, detail) {
  if (!ok) failed++;
  console.log(ok ? `[ok]   ${name}` : `[FAIL] ${name}`, detail === undefined ? "" : JSON.stringify(detail));
}

// fixture: a scratch draft owned by the forged user
const { id } = await (await fetch(`${BASE}/api/posts`, { method: "POST", headers: H, body: JSON.stringify({ contentJson: doc("v0") }) })).json();
try {
  const v0 = (await get(id)).updatedAt;

  // 1. fresh version → saved, and the response carries the new version
  const first = await put(id, { contentJson: doc("v1"), updatedAt: v0 });
  check("fresh updatedAt saves (200)", first.status === 200 && first.body.ok === true, first);
  check("response carries the new updatedAt", typeof first.body.updatedAt === "string" && first.body.updatedAt > v0, { v0, v1: first.body.updatedAt });
  check("row holds the new content", text(await get(id)).endsWith(" v1"));

  // 2. stale version → 409, row untouched
  const stale = await put(id, { contentJson: doc("stale"), updatedAt: v0 });
  check("stale updatedAt answers 409", stale.status === 409, stale);
  check("409 names the current updatedAt", stale.body.updatedAt === first.body.updatedAt, stale.body);
  const after = await get(id);
  check("409 left the row alone", text(after).endsWith(" v1") && after.updatedAt === first.body.updatedAt, { text: text(after), updatedAt: after.updatedAt });

  // 3. not a timestamp → 400
  const garbage = await put(id, { contentJson: doc("garbage"), updatedAt: "not-a-date" });
  check("a malformed updatedAt answers 400", garbage.status === 400, garbage);

  // 4. no updatedAt → unconditional save (legacy callers)
  const legacy = await put(id, { contentJson: doc("legacy") });
  check("a save without updatedAt stays unconditional (200)", legacy.status === 200 && legacy.body.updatedAt > first.body.updatedAt, legacy);
  check("row holds the legacy content", text(await get(id)).endsWith(" legacy"));
} finally {
  // the fixture is only ever a never-published draft carrying our marker
  const gone = await prisma.post.deleteMany({
    where: {
      id: BigInt(id),
      status: "DRAFT",
      channelId: null,
      telegramMessageIds: { isEmpty: true },
      contentJson: { path: ["content", "0", "content", "0", "text"], string_contains: MARK },
    },
  });
  console.log(`[cleanup] deleted ${gone.count} scratch post(s)`);
  await prisma.$disconnect();
}
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
