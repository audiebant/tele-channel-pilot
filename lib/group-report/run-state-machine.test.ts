import { describe, it, expect } from "vitest";
import { canAnalyze, canEditCaption, canGenerateImage, canPublish, STALE_MS } from "./run-state-machine";
import type { ReportState } from "./run-state-machine";

const state = (status: ReportState["status"], over: Partial<ReportState> = {}): ReportState => ({
  status,
  publishPostId: null,
  errorCode: null,
  updatedAt: new Date(1_000_000),
  ...over,
});

const NOW = 1_000_000 + 60_000; // 1min after updatedAt — fresh, in-flight
const STALE_NOW = 1_000_000 + STALE_MS + 1;

describe("canAnalyze", () => {
  it("allows from IMPORTED and FAILED (non-publish failures)", () => {
    expect(canAnalyze(state("IMPORTED"), NOW).ok).toBe(true);
    expect(canAnalyze(state("FAILED", { errorCode: "AI_BAD_JSON" }), NOW).ok).toBe(true);
    expect(canAnalyze(state("FAILED", { errorCode: "IMAGE_REQUEST_FAILED" }), NOW).ok).toBe(true);
  });

  it("refuses retry-analysis after a publish failure (draft is still good)", () => {
    expect(canAnalyze(state("FAILED", { errorCode: "POST_FAILED" }), NOW).ok).toBe(false);
  });

  it("allows a stale ANALYZING run (crashed AI call) but not a fresh one", () => {
    expect(canAnalyze(state("ANALYZING"), STALE_NOW).ok).toBe(true);
    expect(canAnalyze(state("ANALYZING"), NOW).ok).toBe(false);
  });

  it("refuses post-draft states", () => {
    expect(canAnalyze(state("DRAFT_READY"), NOW).ok).toBe(false);
    expect(canAnalyze(state("IMAGE_READY"), NOW).ok).toBe(false);
    expect(canAnalyze(state("SUBMITTED"), NOW).ok).toBe(false);
    expect(canAnalyze(state("PUBLISHED"), NOW).ok).toBe(false);
  });
});

describe("canGenerateImage", () => {
  it("allows from DRAFT_READY, IMAGE_READY (re-roll) and non-publish FAILED", () => {
    expect(canGenerateImage(state("DRAFT_READY"), NOW).ok).toBe(true);
    expect(canGenerateImage(state("IMAGE_READY"), NOW).ok).toBe(true);
    expect(canGenerateImage(state("FAILED", { errorCode: "IMAGE_REQUEST_FAILED" }), NOW).ok).toBe(true);
  });

  it("refuses image re-roll after a publish failure", () => {
    expect(canGenerateImage(state("FAILED", { errorCode: "POST_FAILED" }), NOW).ok).toBe(false);
  });

  it("allows a stale GENERATING_IMAGE run but not a fresh one", () => {
    expect(canGenerateImage(state("GENERATING_IMAGE"), STALE_NOW).ok).toBe(true);
    expect(canGenerateImage(state("GENERATING_IMAGE"), NOW).ok).toBe(false);
  });

  it("refuses IMPORTED and post-submit states", () => {
    expect(canGenerateImage(state("IMPORTED"), NOW).ok).toBe(false);
    expect(canGenerateImage(state("SUBMITTED"), NOW).ok).toBe(false);
    expect(canGenerateImage(state("PUBLISHED"), NOW).ok).toBe(false);
  });
});

describe("canPublish", () => {
  it("requires IMAGE_READY with no existing post", () => {
    expect(canPublish(state("IMAGE_READY")).ok).toBe(true);
    expect(canPublish(state("IMAGE_READY", { publishPostId: 42n })).ok).toBe(false);
    expect(canPublish(state("DRAFT_READY")).ok).toBe(false);
    expect(canPublish(state("SUBMITTED")).ok).toBe(false);
  });

  it("allows re-submit after a write-back publish failure", () => {
    expect(canPublish(state("FAILED", { errorCode: "POST_FAILED", publishPostId: 42n })).ok).toBe(true);
    // AI/image failures are NOT re-submittable — fix that step first
    expect(canPublish(state("FAILED", { errorCode: "AI_BAD_JSON" })).ok).toBe(false);
  });
});

describe("canEditCaption", () => {
  it("allows while the caption is still ours: DRAFT_READY, IMAGE_READY, and a publish failure (re-submittable)", () => {
    expect(canEditCaption(state("DRAFT_READY")).ok).toBe(true);
    expect(canEditCaption(state("IMAGE_READY")).ok).toBe(true);
    expect(canEditCaption(state("FAILED", { errorCode: "POST_FAILED", publishPostId: 9n })).ok).toBe(true);
  });

  it("refuses everything else — before a draft exists, in flight, or once a live Post carries it", () => {
    for (const status of ["IMPORTED", "ANALYZING", "GENERATING_IMAGE", "SUBMITTED", "PUBLISHED"] as const) {
      expect(canEditCaption(state(status)).ok).toBe(false);
    }
    expect(canEditCaption(state("FAILED", { errorCode: "AI_TIMEOUT" })).ok).toBe(false);
    expect(canEditCaption(state("FAILED", { errorCode: "IMAGE_FAILED" })).ok).toBe(false);
  });
});
