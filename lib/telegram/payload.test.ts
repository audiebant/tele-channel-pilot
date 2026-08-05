import { describe, it, expect } from "vitest";
import { buildSendDescriptor } from "./payload";
import type { TiptapDoc } from "./html-serializer";

const doc = (t: string): TiptapDoc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
});
const emptyDoc: TiptapDoc = { type: "doc", content: [{ type: "paragraph" }] };
const img = (key: string) => ({ key, type: "image" as const });
const vid = (key: string) => ({ key, type: "video" as const });

const opts = (overrides: Partial<Parameters<typeof buildSendDescriptor>[0]> = {}) =>
  ({
    doc: doc("hi"),
    media: [],
    buttons: null,
    chatId: "-100",
    ...overrides,
  }) as Parameters<typeof buildSendDescriptor>[0];

describe("buildSendDescriptor — text only", () => {
  it("routes to sendMessage", () => {
    const r = buildSendDescriptor(opts({ doc: doc("hi") }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendMessage");
    expect(r.descriptor.html).toBe("hi");
    expect(r.descriptor.hasText).toBe(true);
    expect(r.descriptor.media).toEqual([]);
    expect(r.descriptor.replyMarkup).toBeUndefined();
  });

  it("rejects empty content", () => {
    expect(buildSendDescriptor(opts({ doc: emptyDoc, media: [] })).ok).toBe(false);
  });

  it("rejects text over 4096", () => {
    expect(buildSendDescriptor(opts({ doc: doc("x".repeat(4097)) })).ok).toBe(false);
  });
});

describe("buildSendDescriptor — single media", () => {
  it("routes to sendPhoto with caption when text present", () => {
    const r = buildSendDescriptor(opts({ media: [img("k1")] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendPhoto");
    expect(r.descriptor.hasText).toBe(true);
    expect(r.descriptor.media).toEqual([{ key: "k1", type: "image" }]);
  });

  it("routes to sendVideo for a single video", () => {
    const r = buildSendDescriptor(opts({ media: [vid("v1")] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendVideo");
  });

  it("omits caption flag when no text", () => {
    const r = buildSendDescriptor(opts({ doc: emptyDoc, media: [img("k1")] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.hasText).toBe(false);
  });

  it("rejects caption over 1024", () => {
    expect(buildSendDescriptor(opts({ doc: doc("x".repeat(1025)), media: [img("k1")] })).ok).toBe(false);
  });
});

describe("buildSendDescriptor — albums & limits", () => {
  it("routes 2 images to sendMediaGroup", () => {
    const r = buildSendDescriptor(opts({ media: [img("k1"), img("k2")] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendMediaGroup");
    expect(r.descriptor.media).toHaveLength(2);
  });

  it("routes a mixed photo/video group to sendMediaGroup", () => {
    const r = buildSendDescriptor(opts({ media: [img("k1"), vid("v1"), img("k2")] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendMediaGroup");
    expect(r.descriptor.media).toHaveLength(3);
  });

  it("rejects more than 10 media", () => {
    const media = Array.from({ length: 11 }, (_, i) => img(`k${i}`));
    const r = buildSendDescriptor(opts({ media }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/超出上限/);
  });
});

describe("buildSendDescriptor — buttons", () => {
  it("attaches reply_markup when buttons are present", () => {
    const r = buildSendDescriptor(
      opts({ buttons: [[{ text: "Open", url: "https://t.me" }]] }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.replyMarkup).toContain('"inline_keyboard"');
    expect(r.descriptor.replyMarkup).toContain("Open");
  });

  it("treats an empty buttons array as no buttons", () => {
    const r = buildSendDescriptor(opts({ buttons: [] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.replyMarkup).toBeUndefined();
  });
});
