import { describe, it, expect } from "vitest";
import { buildPostCreateInput } from "./to-post-adapter";
import type { TiptapDoc } from "@/lib/telegram/html-serializer";

const captionDoc: TiptapDoc = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "标题", marks: [{ type: "bold" }] }] }],
};

const args = {
  report: { status: "IMAGE_READY" as const, publishPostId: null, errorCode: null },
  captionDoc,
  image: { objectKey: "media/abc123.png", mimeType: "image/png" },
  channelId: 1,
  authorId: 7n,
  now: new Date(2026, 8, 22, 12, 0),
};

describe("buildPostCreateInput — the Post INSERT shape", () => {
  it("builds a SCHEDULED post with the caption doc verbatim and one image", () => {
    const r = buildPostCreateInput(args);
    if (!r.ok) throw new Error(r.message);
    expect(r.data.status).toBe("SCHEDULED");
    expect(r.data.scheduledAt).toBe(args.now);
    expect(r.data.authorId).toBe(7n);
    expect(r.data.channelId).toBe(1);
    // Reference equality: the persisted doc is republished, never rebuilt.
    expect(r.data.contentJson).toBe(captionDoc);
    expect(r.data.mediaJson).toEqual([{ key: "media/abc123.png", type: "image" }]);
    expect(r.data.buttonsJson).toBeNull();
  });

  it("allows a re-submit after a write-back publish failure (POST_*)", () => {
    const r = buildPostCreateInput({
      ...args,
      report: { status: "FAILED", publishPostId: 99n, errorCode: "POST_FAILED" },
    });
    expect(r.ok).toBe(true);
  });

  it("refuses a report that is not IMAGE_READY (and not a POST_* failure)", () => {
    expect(
      buildPostCreateInput({ ...args, report: { status: "DRAFT_READY", publishPostId: null, errorCode: null } }).ok,
    ).toBe(false);
    expect(
      buildPostCreateInput({ ...args, report: { status: "SUBMITTED", publishPostId: null, errorCode: null } }).ok,
    ).toBe(false);
    // FAILED from an AI step is not re-submittable either
    expect(
      buildPostCreateInput({ ...args, report: { status: "FAILED", publishPostId: null, errorCode: "AI_BAD_JSON" } }).ok,
    ).toBe(false);
  });

  it("refuses a report that already has a post", () => {
    expect(
      buildPostCreateInput({ ...args, report: { status: "IMAGE_READY", publishPostId: 99n, errorCode: null } }).ok,
    ).toBe(false);
  });

  it("refuses a missing image", () => {
    expect(buildPostCreateInput({ ...args, image: null }).ok).toBe(false);
  });

  it("refuses a non-integer channel id", () => {
    expect(buildPostCreateInput({ ...args, channelId: 1.5 }).ok).toBe(false);
    expect(buildPostCreateInput({ ...args, channelId: 0 }).ok).toBe(false);
  });

  it("re-validates the caption doc — an over-limit doc fails even here", () => {
    const long: TiptapDoc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(2000) }] }],
    };
    expect(buildPostCreateInput({ ...args, captionDoc: long }).ok).toBe(false);
  });
});
