// Official Telegram Login Widget hash verification.
// Uses node:crypto — server-only (route handlers), never the Edge middleware.
//
// Algorithm (https://core.telegram.org/widgets/login#checking-authorization):
//   secret = HMAC_SHA256(key=botToken, msg="")
//   hash   = HMAC_SHA256(key=secret, msg=dataCheckString)
//   dataCheckString = lines of "key=value" sorted by key, excluding "hash"

import { createHmac, timingSafeEqual } from "node:crypto";

export type TgAuthFields = Record<string, string>;

export const DEFAULT_AUTH_MAX_AGE_SEC = 3600; // 1h replay window

export function verifyTelegramAuth(
  data: TgAuthFields,
  botToken: string,
  maxAgeSec: number = DEFAULT_AUTH_MAX_AGE_SEC,
): { ok: true; userId: bigint } | { ok: false; reason: string } {
  const hash = data.hash;
  if (!hash) return { ok: false, reason: "missing hash" };

  const authDate = Number(data.auth_date);
  if (!data.auth_date || !Number.isFinite(authDate)) {
    return { ok: false, reason: "missing auth_date" };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - authDate > maxAgeSec) {
    return { ok: false, reason: "auth_date expired" };
  }

  const dataCheckString = Object.keys(data)
    .filter((k) => k !== "hash")
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join("\n");

  const secret = createHmac("sha256", botToken).update("").digest();
  const computedHex = createHmac("sha256", secret)
    .update(dataCheckString)
    .digest("hex");

  const a = Buffer.from(computedHex, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, reason: "bad hash" };
  }

  if (!data.id) return { ok: false, reason: "missing id" };
  return { ok: true, userId: BigInt(data.id) };
}
