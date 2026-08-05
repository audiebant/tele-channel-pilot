// Resolves the active bot token + chat id.
//
// Bootstrap rule: until the admin binds the bot via /settings/bot, the token
// is read from TELEGRAM_BOT_TOKEN (needed to verify the very first login, when
// no BotConfig row exists yet). After binding, the DB token (decrypted) is the
// sole source of truth — the env var becomes inert, so there is no drift.

import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";

/** Token used to verify Telegram Login Widget hashes. */
export async function getAuthToken(): Promise<string | null> {
  const cfg = await prisma.botConfig.findUnique({ where: { id: 1 } });
  if (cfg) return decryptToken(cfg.botTokenEnc);
  return process.env.TELEGRAM_BOT_TOKEN ?? null;
}

/** Token used to send messages (requires a bound BotConfig). */
export async function getSendToken(): Promise<string | null> {
  const cfg = await prisma.botConfig.findUnique({ where: { id: 1 } });
  if (!cfg) return null;
  return decryptToken(cfg.botTokenEnc);
}

export async function getChatId(): Promise<string | null> {
  const cfg = await prisma.botConfig.findUnique({ where: { id: 1 } });
  return cfg?.chatId ?? null;
}
