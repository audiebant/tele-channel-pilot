// MessageSource registry. The business layer resolves sources by id — a new
// ingestion method is registered here and nothing else changes.

import type { GroupMessageSource } from "./message-source";
import { manualImportSource } from "./manual-import-source";
import { telegramBotSource } from "./telegram-bot-source";

const SOURCES: Map<string, GroupMessageSource> = new Map([
  // Later: telegramClientSource, fileImportSource…
  [manualImportSource.id, manualImportSource],
  [telegramBotSource.id, telegramBotSource],
]);

export function getMessageSource(id: string): GroupMessageSource {
  const source = SOURCES.get(id);
  if (!source) throw new Error(`未知的消息来源：${id}`);
  return source;
}

export { manualImportSource, telegramBotSource };
export type { GroupMessageSource, SourceInput, ManualImportInput, TelegramBotInput } from "./message-source";
