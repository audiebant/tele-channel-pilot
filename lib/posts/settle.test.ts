import { describe, it, expect, vi, beforeEach } from "vitest";

// Database double: what matters here is which rows settlePublish writes for
// which outcome — the Telegram call itself is the caller's business.

vi.mock("@/lib/prisma", () => ({
  prisma: {
    post: { update: vi.fn() },
    postLog: { create: vi.fn() },
    botConfig: { update: vi.fn() },
  },
}));

import { prisma } from "@/lib/prisma";
import type { PublishOutcome } from "@/lib/telegram/publish";
import { settlePublish } from "./settle";

const postUpdate = vi.mocked(prisma.post.update);
const logCreate = vi.mocked(prisma.postLog.create);

beforeEach(() => {
  vi.clearAllMocks();
  postUpdate.mockResolvedValue({} as never);
  logCreate.mockResolvedValue({} as never);
});

describe("settlePublish", () => {
  it("logs a successful attempt under the action it was asked for", async () => {
    await settlePublish(5n, { ok: true, messageId: 77 }, 3);
    expect(logCreate.mock.calls[0][0].data).toEqual({
      postId: 5n,
      action: "PUBLISH",
      outcome: "SUCCESS",
    });

    // A resend is still a publish to Telegram — only the history tells it apart.
    await settlePublish(5n, { ok: true, messageId: 78 }, 3, "RETRY");
    expect(logCreate.mock.calls[1][0].data).toEqual({
      postId: 5n,
      action: "RETRY",
      outcome: "SUCCESS",
    });
  });

  it("logs a failed attempt the same way, with its message", async () => {
    const outcome: PublishOutcome = {
      ok: false,
      error: { kind: "unknown", message: "触发 Telegram 限流" },
      rawError: "429",
    };

    await settlePublish(5n, outcome, 3, "RETRY");
    expect(postUpdate).toHaveBeenCalledWith({
      where: { id: 5n },
      data: { status: "FAILED", attempts: { increment: 1 } },
    });
    expect(logCreate).toHaveBeenCalledWith({
      data: {
        postId: 5n,
        action: "RETRY",
        outcome: "FAILURE",
        errorMessage: "触发 Telegram 限流",
        rawError: "429",
      },
    });
  });
});
