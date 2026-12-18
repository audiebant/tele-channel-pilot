import { describe, it, expect } from "vitest";
import { classifyMessage, collectionHint, SETTLE_MS } from "./source-health";

const rawOf = (message: object) => ({ message });
const replyToBot = { reply_to_message: { from: { is_bot: true } } };

describe("classifyMessage — the kinds a group bot can hear", () => {
  it("commands, replies to the bot and mentions are not ordinary", () => {
    expect(classifyMessage({ text: "/setprivacy", raw: rawOf({}) })).toBe("command");
    expect(classifyMessage({ text: "收到", raw: rawOf(replyToBot) })).toBe("reply-to-bot");
    expect(classifyMessage({ text: "@my_bot 在吗", raw: rawOf({ entities: [{ type: "mention", offset: 0, length: 8 }] }) })).toBe(
      "mention",
    );
    expect(classifyMessage({ text: "看这里", raw: rawOf({ entities: [{ type: "text_mention", offset: 0, length: 3 }] }) })).toBe(
      "mention",
    );
  });

  it("a reply to a human is ordinary, and so is everything else", () => {
    expect(
      classifyMessage({ text: "收到", raw: rawOf({ reply_to_message: { from: { is_bot: false } } }) }),
    ).toBe("ordinary");
    expect(classifyMessage({ text: "早", raw: rawOf({ entities: [{ type: "bold", offset: 0, length: 1 }] }) })).toBe("ordinary");
    expect(classifyMessage({ text: "早", raw: null })).toBe("ordinary");
  });

  it("reads an edited message the same way", () => {
    expect(classifyMessage({ text: "改了", raw: { edited_message: replyToBot } })).toBe("reply-to-bot");
  });
});

describe("collectionHint", () => {
  const registeredAt = new Date("2026-12-18T00:00:00Z");
  const now = new Date(registeredAt.getTime() + SETTLE_MS + 1);
  const pool = (total: number, ordinary: number) => ({ total, windowSize: total, ordinary, lastReceivedAt: null });

  it("says nothing before the webhook had its hour, or when it was never registered", () => {
    expect(collectionHint({ registeredAt, pool: pool(0, 0) }, new Date(registeredAt.getTime() + SETTLE_MS - 1))).toBeNull();
    expect(collectionHint({ registeredAt: null, pool: pool(0, 0) }, now)).toBeNull();
  });

  it("registered an hour and not one message → silent", () => {
    expect(collectionHint({ registeredAt, pool: pool(0, 0) }, now)).toBe("silent");
  });

  it("messages, but no ordinary one → privacy", () => {
    expect(collectionHint({ registeredAt, pool: pool(12, 0) }, now)).toBe("privacy");
  });

  it("one ordinary message means the bot hears the group", () => {
    expect(collectionHint({ registeredAt, pool: pool(12, 3) }, now)).toBeNull();
  });
});
