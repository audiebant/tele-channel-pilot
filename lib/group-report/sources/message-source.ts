// MessageSource — the only seam through which group chat messages enter the
// system. Every ingestion method (manual import now; Telegram bot / client in
// Phase 4+) is one implementation of this interface; the business layer never
// branches on the concrete source.

import type { NormalizedGroupMessage } from "../types";

export type ManualImportInput = { kind: "manual"; raw: string };
// Phase 4 adds: | { kind: "telegram-bot"; channelId: string; … }
// The union grows by adding members here, not by adding if-branches upstream.

export type SourceInput = ManualImportInput;

export interface GroupMessageSource {
  id: string;
  /** Parse/fetch messages. Throws Error with a readable message on bad input. */
  fetch(input: SourceInput): Promise<NormalizedGroupMessage[]>;
}
