import { describe, it, expect, vi } from "vitest";
import { excludeReason, splitNoise } from "./corpus-cleaning";

describe("excludeReason — what stays out of the summary", () => {
  const why = (text: string) => excludeReason({ text });

  it("keeps ordinary talk, even short or with a link in it", () => {
    expect(why("今天这个模型怎么又改了")).toBeNull();
    expect(why("早")).toBeNull();
    expect(why("6")).toBeNull();
    expect(why("哈哈哈")).toBeNull();
    expect(why("@小李 那个 PR 合了吗")).toBeNull();
    expect(why("看这个 https://example.com/a 讲得很清楚")).toBeNull();
    expect(why("这个代理模式怎么配")).toBeNull(); // talk about proxies is talk — 代理 alone is not on the list
  });

  it("link_only: nothing but links and mentions, plus decoration", () => {
    expect(why("https://t.me/somechannel")).toBe("link_only");
    expect(why("t.me/somechannel")).toBe("link_only");
    expect(why("www.example.com/x")).toBe("link_only");
    expect(why("👍👍 https://example.com")).toBe("link_only");
    expect(why("@someone @other")).toBe("link_only");
  });

  it("meaningless: not one letter, digit or Han character", () => {
    expect(why("。。。")).toBe("meaningless");
    expect(why("👍🔥🎉")).toBe("meaningless");
    expect(why("？？？")).toBe("meaningless");
    expect(why(" ")).toBe("meaningless");
  });

  it("ad: hits the keyword list", () => {
    expect(why("低价代理各种模型，私聊")).toBe("ad");
    expect(why("兼职刷单日入三百 加我")).toBe("ad");
  });

  it("the keyword list is replaced by REPORT_NOISE_KEYWORDS", async () => {
    vi.resetModules();
    vi.stubEnv("REPORT_NOISE_KEYWORDS", " 拼车 , 优惠券 ,");
    try {
      const mod = await import("./corpus-cleaning");
      expect([...mod.NOISE_KEYWORDS]).toEqual(["拼车", "优惠券"]);
      expect(mod.excludeReason({ text: "今晚有人拼车吗" })).toBe("ad");
      expect(mod.excludeReason({ text: "低价代理" })).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("splitNoise", () => {
  it("keeps the talk and records what it left out, by row id", () => {
    const m = (dbId: string, text: string) => ({ dbId, text, sender: "a", sentAt: null });
    const { kept, excluded } = splitNoise([
      m("1", "早"),
      m("2", "https://t.me/x"),
      m("3", "兼职日入三百"),
      m("4", "。。。"),
      m("5", "正常聊"),
    ]);
    expect(kept.map((x) => x.dbId)).toEqual(["1", "5"]);
    expect(excluded).toEqual([
      { id: "2", reason: "link_only" },
      { id: "3", reason: "ad" },
      { id: "4", reason: "meaningless" },
    ]);
  });
});
