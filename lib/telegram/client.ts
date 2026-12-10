// Thin Telegram Bot API HTTP wrapper.
// ARCHITECTURE RULE: this file must contain NO business logic.
// It only assembles requests and returns the raw response. All decisions
// (send-method choice, error mapping, retries) live in the service/route layer.

const BASE = "https://api.telegram.org";

export interface TgOk<T> {
  ok: true;
  result: T;
}
export interface TgErr {
  ok: false;
  error_code: number;
  description: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}
export type TgResponse<T> = TgOk<T> | TgErr;

export interface TgUser {
  id: number;
  is_bot: boolean;
  first_name: string;
  username?: string;
}
export interface TgChat {
  id: number;
  type: string;
  title?: string;
  username?: string;
}
export interface TgMessage {
  message_id: number;
  date: number;
  chat: TgChat;
  text?: string;
}

/** POST a method with a JSON body. */
export async function tgJson<T>(
  token: string,
  method: string,
  params: Record<string, unknown>,
): Promise<TgResponse<T>> {
  const res = await fetch(`${BASE}/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  return (await res.json()) as TgResponse<T>;
}

/** POST a method with a multipart/form-data body (for file uploads). */
export async function tgForm<T>(
  token: string,
  method: string,
  form: FormData,
): Promise<TgResponse<T>> {
  const res = await fetch(`${BASE}/bot${token}/${method}`, {
    method: "POST",
    body: form,
  });
  return (await res.json()) as TgResponse<T>;
}

/** GET a file by the `file_path` returned from getFile. Raw bytes; no mapping. */
export async function tgDownload(
  token: string,
  filePath: string,
): Promise<{ body: Uint8Array<ArrayBuffer>; contentType?: string }> {
  const res = await fetch(`${BASE}/file/bot${token}/${filePath}`);
  if (!res.ok) throw new Error(`telegram file download failed: HTTP ${res.status}`);
  return {
    body: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get("content-type") ?? undefined,
  };
}
