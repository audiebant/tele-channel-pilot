import { describe, it, expect, vi, beforeEach } from "vitest";

// Telegram and storage are replaced wholesale: what matters here is what the
// outcome carries, not what went over the wire.

vi.mock("@/lib/telegram/client", () => ({
  tgJson: vi.fn(),
  tgForm: vi.fn(),
}));
vi.mock("@/lib/media/storage-adapter", () => ({
  getStorage: () => ({
    get: async () => ({ body: new Uint8Array([1]), contentType: "image/jpeg" }),
  }),
}));

import { tgJson, tgForm } from "@/lib/telegram/client";
import { publishPost } from "./publish";

const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hi" }] }] };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("publishPost outcome", () => {
  it("a single message answers with one id", async () => {
    vi.mocked(tgJson).mockResolvedValue({ ok: true, result: { message_id: 77, date: 0, chat: { id: 1, type: "channel" } } });
    const out = await publishPost({ contentJson: doc, mediaJson: [], buttonsJson: null, chatId: "-100", token: "t" });
    expect(out).toEqual({ ok: true, messageIds: [77] });
  });

  it("an album keeps every message id, in order — retract and in-place edit need all of them", async () => {
    vi.mocked(tgForm).mockResolvedValue({
      ok: true,
      result: [11, 12, 13].map((message_id) => ({ message_id, date: 0, chat: { id: 1, type: "channel" } })),
    });
    const media = ["a.jpg", "b.jpg", "c.jpg"].map((key) => ({ key, type: "image" }));
    const out = await publishPost({ contentJson: doc, mediaJson: media, buttonsJson: null, chatId: "-100", token: "t" });
    expect(out).toEqual({ ok: true, messageIds: [11, 12, 13] });
    expect(vi.mocked(tgForm).mock.calls[0][1]).toBe("sendMediaGroup");
  });

  it("a refused send carries no id", async () => {
    vi.mocked(tgJson).mockResolvedValue({ ok: false, error_code: 403, description: "Forbidden: bot is not in the channel" });
    const out = await publishPost({ contentJson: doc, mediaJson: [], buttonsJson: null, chatId: "-100", token: "t" });
    expect(out.ok).toBe(false);
    expect(out.messageIds).toEqual([]);
    expect(out.error?.kind).toBe("channel");
  });
});
