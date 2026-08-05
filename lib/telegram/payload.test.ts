import { describe, it, expect } from "vitest";
import { buildSendDescriptor } from "./payload";
import type { TiptapDoc } from "./html-serializer";

const doc = (t: string): TiptapDoc => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: t }] }],
});
const emptyDoc: TiptapDoc = { type: "doc", content: [{ type: "paragraph" }] };
const img = (key: string) => ({ key, type: "image" as const });

describe("buildSendDescriptor — text only", () => {
  it("routes to sendMessage with HTML parse_mode", () => {
    const r = buildSendDescriptor({ doc: doc("hi"), media: [], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendMessage");
    expect(r.descriptor.fields).toEqual({ chat_id: "-100", text: "hi", parse_mode: "HTML" });
    expect(r.descriptor.mediaKeys).toEqual([]);
  });

  it("rejects empty content", () => {
    const r = buildSendDescriptor({ doc: emptyDoc, media: [], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(false);
  });

  it("rejects text over 4096", () => {
    const r = buildSendDescriptor({ doc: doc("x".repeat(4097)), media: [], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(false);
  });
});

describe("buildSendDescriptor — single image", () => {
  it("routes to sendPhoto with caption when text present", () => {
    const r = buildSendDescriptor({ doc: doc("cap"), media: [img("k1")], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendPhoto");
    expect(r.descriptor.fields.caption).toBe("cap");
    expect(r.descriptor.fields.parse_mode).toBe("HTML");
    expect(r.descriptor.mediaKeys).toEqual(["k1"]);
  });

  it("omits caption when no text", () => {
    const r = buildSendDescriptor({ doc: emptyDoc, media: [img("k1")], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.descriptor.method).toBe("sendPhoto");
    expect(r.descriptor.fields.caption).toBeUndefined();
  });

  it("rejects caption over 1024", () => {
    const r = buildSendDescriptor({ doc: doc("x".repeat(1025)), media: [img("k1")], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(false);
  });
});

describe("buildSendDescriptor — albums & limits (M1 gates)", () => {
  it("rejects multi-image albums (M1)", () => {
    const r = buildSendDescriptor({ doc: doc("a"), media: [img("k1"), img("k2")], buttons: null, chatId: "-100" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/相册/);
  });

  it("rejects more than 10 media", () => {
    const media = Array.from({ length: 11 }, (_, i) => img(`k${i}`));
    const r = buildSendDescriptor({ doc: doc("a"), media, buttons: null, chatId: "-100" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/超出上限/);
  });
});
