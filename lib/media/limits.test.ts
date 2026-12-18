import { describe, it, expect } from "vitest";
import { uploadProblem, IMAGE_MAX_BYTES, VIDEO_MAX_BYTES } from "./limits";

describe("uploadProblem", () => {
  it("takes the three photo formats Telegram renders as photos, up to 10MB", () => {
    for (const type of ["image/jpeg", "image/png", "image/webp"]) {
      expect(uploadProblem({ type, size: IMAGE_MAX_BYTES })).toBeNull();
      expect(uploadProblem({ type, size: IMAGE_MAX_BYTES + 1 })).toMatch(/图片超过 10MB/);
    }
  });

  it("refuses other image formats by name — they would not be a photo on Telegram", () => {
    for (const type of ["image/gif", "image/svg+xml", "image/heic"]) {
      expect(uploadProblem({ type, size: 1000 })).toMatch(/Telegram 不支持该图片格式/);
    }
  });

  it("takes any video up to 50MB", () => {
    expect(uploadProblem({ type: "video/mp4", size: VIDEO_MAX_BYTES })).toBeNull();
    expect(uploadProblem({ type: "video/quicktime", size: VIDEO_MAX_BYTES + 1 })).toMatch(/视频超过 50MB/);
  });

  it("refuses everything else", () => {
    expect(uploadProblem({ type: "application/pdf", size: 10 })).toBe("仅支持图片或视频");
    expect(uploadProblem({ type: "", size: 10 })).toBe("仅支持图片或视频");
  });
});
