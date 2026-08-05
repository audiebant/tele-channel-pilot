// E2E preflight: confirm the bot token is valid and the bot can access the channel.
//   TG_TOKEN=... TG_CHAT=... node scripts/e2e-preflight.mjs
const tok = process.env.TG_TOKEN;
const chat = process.env.TG_CHAT;
if (!tok || !chat) { console.error("need TG_TOKEN and TG_CHAT"); process.exit(2); }
const call = (m, b) =>
  fetch(`https://api.telegram.org/bot${tok}/${m}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b || {}),
  }).then((r) => r.json());

const me = await call("getMe");
const gc = await call("getChat", { chat_id: chat });
const mc = await call("getChatMemberCount", { chat_id: chat });

console.log("getMe      :", me.ok ? `OK  @${me.result.username}  id=${me.result.id}  is_bot=${me.result.is_bot}` : `FAIL ${JSON.stringify(me)}`);
console.log("getChat    :", gc.ok ? `OK  title="${gc.result.title}"  type=${gc.result.type}` : `FAIL ${JSON.stringify(gc)}`);
console.log("members    :", mc.ok ? mc.result : `FAIL ${JSON.stringify(mc)}`);
console.log("bot_username:", me.ok ? me.result.username : "(n/a)");
