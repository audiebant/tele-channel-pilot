// Resolves the login-bot token and per-channel bindings.
//
// Login verification uses the single login bot (TELEGRAM_BOT_TOKEN env) — the
// Telegram Login Widget is for one bot. Publishing uses each Post's target
// channel binding (BotConfig row), which carries its own bot token + chat id.

import { prisma } from "@/lib/prisma";
import { decryptToken } from "@/lib/crypto";

export interface ResolvedChannel {
  id: number;
  label: string;
  token: string;
  chatId: string;
}

/** Token used to verify Telegram Login Widget hashes (the login bot). */
export async function getAuthToken(): Promise<string | null> {
  return process.env.TELEGRAM_BOT_TOKEN ?? null;
}

/** Load a channel binding with its decrypted token. */
export async function getChannel(id: number): Promise<ResolvedChannel | null> {
  const cfg = await prisma.botConfig.findUnique({ where: { id } });
  if (!cfg) return null;
  return {
    id: cfg.id,
    label: cfg.label,
    token: decryptToken(cfg.botTokenEnc),
    chatId: cfg.chatId,
  };
}
