// TelegramBotSource — pool-backed MessageSource. The webhook (Phase 4) fills
// the GroupMessage pool; this source READS it for a time window. It is the
// only way auto reports (and any future "create report from pool" action)
// consume collected messages — through the same fetch() seam as manual import.

import { prisma } from "@/lib/prisma";
import type { NormalizedGroupMessage } from "../types";
import type { GroupMessageSource, TelegramBotInput } from "./message-source";

/** Raw messages one fetch reads at most: the newest this many inside the window. */
export const FETCH_MAX = 5000;

export const telegramBotSource: GroupMessageSource = {
  id: "telegram-bot",
  async fetch(input: TelegramBotInput): Promise<NormalizedGroupMessage[]> {
    // Newest first under the cap, then back to chronological: a day with more
    // than FETCH_MAX messages keeps its tail, which is what a report is about.
    const rows = await prisma.groupMessage.findMany({
      where: {
        source: "telegram-bot",
        sourceConfigId: input.sourceConfigId,
        ...(input.chatId ? { chatId: input.chatId } : {}),
        sentAt: { gte: input.since, lt: input.until },
      },
      orderBy: { sentAt: "desc" },
      take: FETCH_MAX,
    });
    return rows.reverse().map((r) => ({
      sender: r.sender,
      sentAt: r.sentAt,
      text: r.text,
      externalId: r.externalId ?? undefined,
      dbId: r.id.toString(),
    }));
  },
};
