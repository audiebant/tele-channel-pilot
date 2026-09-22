import { describe, it, expect } from "vitest";
import { normalizeTelegramUpdate } from "./normalize";
import type { TelegramUpdatePayload } from "./normalize";

const update = (over: Partial<TelegramUpdatePayload> = {}): TelegramUpdatePayload => ({
  update_id: 9001,
  message: {
    message_id: 42,
    date: 1758551000,
    text: "今天这个模型怎么又改了",
    chat: { id: -1001234, type: "supergroup", title: "茶馆 V3.0" },
    from: { id: 7, first_name: "阿明", username: "aming" },
  },
  ...over,
});

describe("normalizeTelegramUpdate — happy paths", () => {
  it("normalizes a group text message", () => {
    const r = normalizeTelegramUpdate(update());
    if (!r) throw new Error("should normalize");
    expect(r.message).toEqual({
      sender: "aming",
      sentAt: new Date(1758551000 * 1000),
      text: "今天这个模型怎么又改了",
      externalId: "9001",
    });
    expect(r.chatId).toBe("-1001234");
    expect(r.chatTitle).toBe("茶馆 V3.0");
  });

  it("uses caption for media messages and falls back from username to name", () => {
    const r = normalizeTelegramUpdate(
      update({
        message: {
          message_id: 43,
          date: 1758551001,
          caption: "看这张图",
          chat: { id: -1001234, type: "group" },
          from: { id: 8, first_name: "小李", last_name: "王" },
        },
      }),
    );
    if (!r) throw new Error("should normalize");
    expect(r.message.text).toBe("看这张图");
    expect(r.message.sender).toBe("小李 王");
  });

  it("handles edited_message updates (re-normalized, deduped by update_id)", () => {
    const base = update();
    const r = normalizeTelegramUpdate({ update_id: 9002, edited_message: base.message });
    if (!r) throw new Error("should normalize");
    expect(r.message.externalId).toBe("9002");
  });
});

describe("normalizeTelegramUpdate — ignorable inputs", () => {
  it("ignores private chats and channels", () => {
    const priv = update({ message: { ...update().message!, chat: { id: 1, type: "private" } } });
    expect(normalizeTelegramUpdate(priv)).toBeNull();
    const chan = update({ message: { ...update().message!, chat: { id: -100, type: "channel" } } });
    expect(normalizeTelegramUpdate(chan)).toBeNull();
  });

  it("ignores media-only and empty-text messages", () => {
    const media = update({ message: { ...update().message!, text: undefined, caption: undefined } });
    expect(normalizeTelegramUpdate(media)).toBeNull();
  });

  it("ignores non-message updates (callbacks etc.) and junk", () => {
    expect(normalizeTelegramUpdate({ update_id: 1, callback_query: {} })).toBeNull();
    expect(normalizeTelegramUpdate(null)).toBeNull();
    expect(normalizeTelegramUpdate({})).toBeNull();
    expect(normalizeTelegramUpdate("junk")).toBeNull();
  });
});
