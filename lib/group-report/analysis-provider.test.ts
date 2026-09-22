import { describe, it, expect } from "vitest";
import { parseAnalysisContent } from "./analysis-provider";

describe("parseAnalysisContent — model output tolerance", () => {
  it("parses a bare JSON object", () => {
    const r = parseAnalysisContent('{"title": "群报"}');
    if (!r.ok) throw new Error(r.message);
    expect(r.data).toEqual({ title: "群报" });
  });

  it("strips ```json fences", () => {
    const r = parseAnalysisContent('```json\n{"a": 1}\n```');
    if (!r.ok) throw new Error(r.message);
    expect(r.data).toEqual({ a: 1 });
  });

  it("rejects prose-prefixed JSON cleanly", () => {
    expect(parseAnalysisContent('好的，这是结果：{"a": 1}').ok).toBe(false);
  });

  it("rejects empty / non-object output", () => {
    expect(parseAnalysisContent("").ok).toBe(false);
    expect(parseAnalysisContent('["array"]').ok).toBe(false);
    expect(parseAnalysisContent("{broken").ok).toBe(false);
  });
});
