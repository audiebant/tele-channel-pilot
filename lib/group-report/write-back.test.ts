import { describe, it, expect } from "vitest";
import { planWriteBack } from "./write-back";
import type { PostStatus } from "@prisma/client";

const post = (status: PostStatus) => ({ status });

describe("planWriteBack — Post status → report action", () => {
  it("PUBLISHED maps to publish", () => {
    expect(planWriteBack(post("PUBLISHED"))).toEqual({ action: "publish" });
  });

  it("FAILED maps to fail", () => {
    expect(planWriteBack(post("FAILED")).action).toBe("fail");
  });

  it("in-flight statuses (SCHEDULED/SENDING) and DRAFT map to none", () => {
    expect(planWriteBack(post("SCHEDULED"))).toEqual({ action: "none" });
    expect(planWriteBack(post("SENDING"))).toEqual({ action: "none" });
    expect(planWriteBack(post("DRAFT"))).toEqual({ action: "none" });
  });

  it("a missing post maps to fail (deleted out-of-band)", () => {
    const r = planWriteBack(null);
    expect(r.action).toBe("fail");
    if (r.action === "fail") expect(r.message).toContain("不存在");
  });
});
