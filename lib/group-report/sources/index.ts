// MessageSource registry. The business layer resolves sources by id — a new
// ingestion method is registered here and nothing else changes.

import type { GroupMessageSource } from "./message-source";
import { manualImportSource } from "./manual-import-source";

const SOURCES: Map<string, GroupMessageSource> = new Map([
  // Phase 4+: telegramBotSource, telegramClientSource
  [manualImportSource.id, manualImportSource],
]);

export function getMessageSource(id: string): GroupMessageSource {
  const source = SOURCES.get(id);
  if (!source) throw new Error(`未知的消息来源：${id}`);
  return source;
}

export { manualImportSource };
export type { GroupMessageSource, SourceInput, ManualImportInput } from "./message-source";
