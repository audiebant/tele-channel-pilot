// MessageSource — the only seam through which group chat messages enter the
// system. Every ingestion method (manual import now; Telegram bot / client in
// Phase 4+) is one implementation of this interface; the business layer never
// branches on the concrete source.

import type { NormalizedGroupMessage } from "../types";

export type ManualImportInput = { kind: "manual"; raw: string };
/** Reads the webhook-filled pool for a time window (Phase 5 auto reports). */
export type TelegramBotInput = {
  kind: "telegram-bot";
  chatId?: string; // undefined = all groups sharing this source
  since: Date;
  until: Date; // exclusive
};
// Later sources (telegram-client, file import…) join this union — the business
// layer never branches on the concrete kind.

export type SourceInput = ManualImportInput | TelegramBotInput;

export interface GroupMessageSource {
  id: string;
  /** Parse/fetch messages. Throws Error with a readable message on bad input. */
  fetch(input: SourceInput): Promise<NormalizedGroupMessage[]>;
}
