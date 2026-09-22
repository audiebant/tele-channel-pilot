import { describe, it, expect } from "vitest";
import { buildAnalysisMessages, buildImagePrompt, ANALYSIS_PROMPT_VERSION } from "./prompts";
import type { GroupReportContext, GroupReportDraft } from "./types";

const ctx: GroupReportContext = {
  sourceId: "manual",
  periodStart: null,
  periodEnd: null,
  messageCount: 2,
  participantCount: 2,
  transcript: "[时间未知] 阿明: 早",
};

const draft: GroupReportDraft = {
  title: "t",
  summary: "s",
  keyPoints: [],
  sentiment: "轻松",
  topics: [],
  theme: "老报纸",
  imagePrompt: "x".repeat(1200),
  sourceMessageIds: [],
};

describe("prompts — analysis-v1", () => {
  it("system message embeds the JSON schema and constraints", () => {
    const msgs = buildAnalysisMessages(ctx);
    expect(msgs[0].role).toBe("system");
    expect(msgs[0].content).toContain('"imagePrompt"');
    expect(msgs[0].content).toContain("不编造事实");
  });

  it("user message carries the transcript and stats", () => {
    const msgs = buildAnalysisMessages(ctx);
    expect(msgs[1].role).toBe("user");
    expect(msgs[1].content).toContain("[时间未知] 阿明: 早");
    expect(msgs[1].content).toContain("2 条消息");
  });

  it("carries a prompt version", () => {
    expect(ANALYSIS_PROMPT_VERSION).toBe("analysis-v1");
  });
});

describe("prompts — image prompt assembly", () => {
  it("truncates to the provider cap", () => {
    expect(buildImagePrompt(draft)).toHaveLength(1000);
  });

  it("passes through short prompts untouched", () => {
    expect(buildImagePrompt({ ...draft, imagePrompt: "画一张" })).toBe("画一张");
  });
});
