import { describe, it, expect } from "vitest";
import { joinUrl } from "./openai-compat";

describe("joinUrl — base/path joining", () => {
  it("joins with and without trailing slash on the base", () => {
    expect(joinUrl("https://open.bigmodel.cn/api/paas/v4", "/chat/completions")).toBe(
      "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    );
    expect(joinUrl("https://open.bigmodel.cn/api/paas/v4/", "/chat/completions")).toBe(
      "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    );
    expect(joinUrl("https://x.example//", "/y")).toBe("https://x.example/y");
  });
});
