// Single source of truth for mapping raw Telegram API errors to actionable,
// user-facing messages. Shared by bot-binding (Phase 2) and publish/retry
// (Phase 5). Do not duplicate this classification elsewhere.

export interface TgError {
  error_code: number;
  description: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}

export type ErrorKind =
  | "token"
  | "channel"
  | "length"
  | "rate"
  | "network"
  | "unknown";

export interface FriendlyError {
  kind: ErrorKind;
  message: string;
  retryAfter?: number;
}

export function mapTelegramError(e: TgError): FriendlyError {
  const code = e.error_code;
  const desc = (e.description ?? "").toLowerCase();

  if (code === 401 || desc.includes("unauthorized")) {
    return {
      kind: "token",
      message: "Token 校验失败，请重新从 @BotFather 获取有效 Token。",
    };
  }
  if (
    code === 403 ||
    desc.includes("forbidden") ||
    desc.includes("chat not found") ||
    desc.includes("kicked") ||
    desc.includes("not enough rights")
  ) {
    return {
      kind: "channel",
      message:
        "未找到该频道或机器人无权限：请确认 Chat ID 正确，且机器人已被添加为频道管理员并授予发布消息权限。",
    };
  }
  // Telegram words it as "message is too long", "caption is too long", MESSAGE_TOO_LONG, MEDIA_CAPTION_TOO_LONG…
  if (desc.includes("too long") || desc.includes("too_long")) {
    return {
      kind: "length",
      message: "内容超出 Telegram 限制（纯文本 4096 / 图片说明 1024）。",
    };
  }
  if (code === 429) {
    const retryAfter = e.parameters?.retry_after ?? 60;
    return {
      kind: "rate",
      message: `触发 Telegram 限流，请等待 ${retryAfter} 秒后重试。`,
      retryAfter,
    };
  }
  return {
    kind: "unknown",
    message: `Telegram 返回错误（${code}）：${e.description}`,
  };
}

export function mapNetworkError(): FriendlyError {
  return {
    kind: "network",
    message: "网络异常，无法连接 Telegram API，请稍后重试。",
  };
}
