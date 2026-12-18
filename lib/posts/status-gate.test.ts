import { describe, it, expect, vi, beforeEach } from "vitest";

// Database double: only which rows the claim touches matters here.

vi.mock("@/lib/prisma", () => ({
  prisma: { post: { updateMany: vi.fn() } },
}));

import { prisma } from "@/lib/prisma";
import { sendRefusal, logActionFor, claimForSend } from "./status-gate";

const updateMany = vi.mocked(prisma.post.updateMany);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("sendRefusal", () => {
  it("lets a draft, a failed post and a scheduled post through", () => {
    expect(sendRefusal("DRAFT")).toBeNull();
    expect(sendRefusal("FAILED")).toBeNull();
    expect(sendRefusal("SCHEDULED")).toBeNull();
  });

  it("refuses a published post — that is what in-place edit is for", () => {
    expect(sendRefusal("PUBLISHED")).toMatch(/原地更新/);
  });

  it("refuses a post that is mid-send", () => {
    expect(sendRefusal("SENDING")).toMatch(/发送中/);
  });
});

describe("logActionFor", () => {
  it("a resend of a failed post is a RETRY, whichever button asked", () => {
    expect(logActionFor("FAILED")).toBe("RETRY");
    expect(logActionFor("DRAFT")).toBe("PUBLISH");
    expect(logActionFor("SCHEDULED")).toBe("PUBLISH");
  });
});

describe("claimForSend", () => {
  it("claims only from a sendable status, by an atomic conditional update", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    expect(await claimForSend(7n)).toBe(true);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 7n, status: { in: ["DRAFT", "FAILED", "SCHEDULED"] }, deletedAt: null },
      data: { status: "SENDING" },
    });
  });

  it("reports false when the row was no longer sendable (someone else holds it)", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    expect(await claimForSend(7n)).toBe(false);
  });
});
