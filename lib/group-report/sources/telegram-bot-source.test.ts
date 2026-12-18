import { describe, it, expect, vi, beforeEach } from "vitest";

// Pool double: the query shape (window, bot, order, cap) is the contract here.

vi.mock("@/lib/prisma", () => ({
  prisma: { groupMessage: { findMany: vi.fn() } },
}));

import { prisma } from "@/lib/prisma";
import { FETCH_MAX, telegramBotSource } from "./telegram-bot-source";

const findMany = vi.mocked(prisma.groupMessage.findMany);

const since = new Date("2026-09-21T16:00:00Z"); // Sep 22 00:00 in Shanghai
const until = new Date("2026-09-22T16:00:00Z");
const row = (id: number, minute: number) => ({
  id: BigInt(id),
  source: "telegram-bot",
  sourceConfigId: 7n as bigint | null,
  externalId: String(id * 10),
  chatId: null as string | null,
  sender: `群友${id}`,
  sentAt: new Date(Date.UTC(2026, 8, 22, 0, minute)) as Date | null,
  text: `消息${id}`,
  raw: null,
  createdAt: new Date(Date.UTC(2026, 8, 22, 0, minute)),
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("telegram-bot-source.fetch", () => {
  it("reads one bot's window newest-first under a cap, and hands back chronological", async () => {
    findMany.mockResolvedValue([row(3, 3), row(2, 2), row(1, 1)]); // what Postgres answers for desc
    const out = await telegramBotSource.fetch({ kind: "telegram-bot", sourceConfigId: 7n, since, until });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        source: "telegram-bot",
        sourceConfigId: 7n,
        sentAt: { gte: since, lt: until },
      },
      orderBy: { sentAt: "desc" },
      take: FETCH_MAX,
    });
    expect(FETCH_MAX).toBe(5000);
    expect(out.map((m) => m.text)).toEqual(["消息1", "消息2", "消息3"]);
    expect(out[0]).toEqual({
      sender: "群友1",
      sentAt: row(1, 1).sentAt,
      text: "消息1",
      externalId: "10",
      dbId: "1",
    });
  });

  it("narrows the window to one chat when the source is bound to one", async () => {
    findMany.mockResolvedValue([]);
    await telegramBotSource.fetch({ kind: "telegram-bot", sourceConfigId: 7n, chatId: "-1001", since, until });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          source: "telegram-bot",
          sourceConfigId: 7n,
          chatId: "-1001",
          sentAt: { gte: since, lt: until },
        },
      }),
    );
  });
});
