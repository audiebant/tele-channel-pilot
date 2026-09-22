import { describe, it, expect } from "vitest";
import { parseManualImport } from "./manual-import-source";

const NOW = new Date(2026, 8, 22, 15, 0); // 2026-09-22 15:00 local

describe("parseManualImport — JSON path", () => {
  it("parses a well-shaped message array", () => {
    const r = parseManualImport(
      JSON.stringify([
        { sender: "阿明", timestamp: "2026-09-22T10:23:11+08:00", text: "今天这个模型怎么又改了" },
        { sender: "小李", text: "正常" },
      ]),
      NOW,
    );
    if (!r.ok) throw new Error(r.message);
    expect(r.messages).toHaveLength(2);
    expect(r.messages[0].sender).toBe("阿明");
    expect(r.messages[0].sentAt).toEqual(new Date("2026-09-22T10:23:11+08:00"));
    expect(r.messages[1].sentAt).toBeNull();
  });

  it("rejects valid JSON that is not a message array", () => {
    const r = parseManualImport('[{"foo": 1}]', NOW);
    expect(r.ok).toBe(false);
  });

  it("rejects an empty array", () => {
    const r = parseManualImport("[]", NOW);
    expect(r.ok).toBe(false);
  });
});

describe("parseManualImport — text path", () => {
  it("parses blank-line separated blocks: first line sender, rest body", () => {
    const r = parseManualImport("阿明\n今天这个模型怎么又改了\n又崩了一次\n\n小李\n正常", NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages).toEqual([
      { sender: "阿明", sentAt: null, text: "今天这个模型怎么又改了\n又崩了一次", raw: "阿明\n今天这个模型怎么又改了\n又崩了一次" },
      { sender: "小李", sentAt: null, text: "正常", raw: "小李\n正常" },
    ]);
  });

  it("strips a HH:mm suffix from the sender line and pairs it with today", () => {
    const r = parseManualImport("阿明 10:23\n早上好", NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages[0].sender).toBe("阿明");
    expect(r.messages[0].sentAt).toEqual(new Date(2026, 8, 22, 10, 23));
  });

  it("strips an ISO date suffix from the sender line", () => {
    const r = parseManualImport("小李 2026-09-21 09:15\n昨天就该发了", NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages[0].sender).toBe("小李");
    expect(r.messages[0].sentAt).toEqual(new Date(2026, 8, 21, 9, 15));
  });

  it("keeps an invalid clock suffix as part of the sender", () => {
    const r = parseManualImport("阿明 25:99\n刷屏", NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages[0].sender).toBe("阿明 25:99");
    expect(r.messages[0].sentAt).toBeNull();
  });

  it("single-line block yields sender with empty text", () => {
    const r = parseManualImport("阿明", NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages[0]).toEqual({ sender: "阿明", sentAt: null, text: "", raw: "阿明" });
  });

  it("a bracket-prefixed but invalid JSON string falls through to text parsing", () => {
    const r = parseManualImport("[扯淡] 老周\n这是什么格式", NOW);
    if (!r.ok) throw new Error(r.message);
    expect(r.messages[0].sender).toBe("[扯淡] 老周");
  });
});

describe("parseManualImport — guards", () => {
  it("rejects empty input", () => {
    expect(parseManualImport("   \n ", NOW).ok).toBe(false);
  });

  it("rejects oversized input", () => {
    const r = parseManualImport("阿明\n" + "x".repeat(201 * 1024), NOW);
    expect(r.ok).toBe(false);
  });

  it("rejects more than 2000 blocks", () => {
    const raw = Array.from({ length: 2001 }, (_, i) => `群友${i}\n消息${i}`).join("\n\n");
    const r = parseManualImport(raw, NOW);
    expect(r.ok).toBe(false);
  });
});
