// Direct Bot API calls with a SourceConfig's own token — webhook administration
// only (setWebhook / deleteWebhook / getWebhookInfo). Deliberately NOT routed
// through the send pipeline's client: the group-report domain never touches it,
// and this bot is a group member, not a channel admin.

import { decryptToken } from "@/lib/crypto";

export type BotApiMethod = "setWebhook" | "deleteWebhook" | "getWebhookInfo";

export type BotApiResult<T> = { ok: true; result: T } | { ok: false; error: string };

/** What getWebhookInfo answers (the fields this panel reads). */
export interface WebhookInfo {
  url: string;
  pending_update_count: number;
  last_error_date?: number;
  last_error_message?: string;
  ip_address?: string;
}

/**
 * One POST to the Bot API. Never throws: a network failure and Telegram's own
 * error both come back as `{ ok: false, error }` with a readable reason.
 */
export async function callSourceBot<T = unknown>(
  token: string,
  method: BotApiMethod,
  body: Record<string, unknown> = {},
): Promise<BotApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    return { ok: false, error: `Telegram 调用失败（${e instanceof Error ? e.message : String(e)}）` };
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: T };
  if (!res.ok || data.ok !== true) {
    return { ok: false, error: data.description ?? `HTTP ${res.status}` };
  }
  return { ok: true, result: data.result as T };
}

/** The source's bot token in the clear — for one call; null when it no longer decrypts. */
export function decryptSourceToken(stored: Uint8Array): string | null {
  try {
    return decryptToken(stored);
  } catch {
    return null;
  }
}
