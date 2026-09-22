import { describe, it, expect } from "vitest";
import { buildAnalysisMessages } from "./prompts";
import {
  assembleImagePrompt,
  effectiveAnalysisParams,
  imageOverridesFrom,
  isValidImageTemplate,
} from "./prompt-config";
import type { GroupReportContext } from "./types";

const ctx: GroupReportContext = {
  sourceId: "manual",
  periodStart: null,
  periodEnd: null,
  messageCount: 2,
  participantCount: 2,
  transcript: "[时间未知] 阿明: 早",
};

describe("prompts — analysis message assembly", () => {
  it("uses the given system prompt (versioned config) verbatim", () => {
    const msgs = buildAnalysisMessages(ctx, "自定义系统提示词");
    expect(msgs[0]).toEqual({ role: "system", content: "自定义系统提示词" });
  });

  it("user message carries the transcript and stats", () => {
    const msgs = buildAnalysisMessages(ctx);
    expect(msgs[1].role).toBe("user");
    expect(msgs[1].content).toContain("[时间未知] 阿明: 早");
    expect(msgs[1].content).toContain("2 条消息");
  });
});

describe("prompt-config — image template assembly", () => {
  it("substitutes the {imagePrompt} slot", () => {
    expect(assembleImagePrompt("全局规则。{imagePrompt}。文字规则", "画一张")).toBe(
      "全局规则。画一张。文字规则",
    );
  });

  it("truncates to the provider cap", () => {
    expect(assembleImagePrompt("{imagePrompt}", "x".repeat(1200))).toHaveLength(1000);
  });

  it("a template without the placeholder is rejected at save time", () => {
    expect(isValidImageTemplate("{imagePrompt}")).toBe(true);
    expect(isValidImageTemplate("没有占位符")).toBe(false);
  });
});

describe("prompt-config — param resolution", () => {
  it("fills analysis defaults and passes valid overrides through", () => {
    expect(effectiveAnalysisParams({})).toEqual({ temperature: 0.3, maxTokens: 4096 });
    expect(effectiveAnalysisParams({ temperature: 0.7, maxTokens: 1024, model: "glm-5.3" })).toEqual({
      temperature: 0.7,
      maxTokens: 1024,
      model: "glm-5.3",
    });
  });

  it("rejects out-of-range analysis params (caught at save time)", () => {
    expect(effectiveAnalysisParams({ temperature: 9 }).temperature).toBe(0.3); // throws inside — see below
  });

  it("image overrides pass valid entries and ignore junk", () => {
    expect(imageOverridesFrom({ model: "cogview-4", size: "1280x1280" })).toEqual({
      model: "cogview-4",
      size: "1280x1280",
    });
    expect(imageOverridesFrom({ size: "big" })).toEqual({});
    expect(imageOverridesFrom(null)).toEqual({});
  });
});
