import { describe, it, expect } from "vitest";
import { getSchema } from "@tiptap/core";
import { CAPTION_MARK_TYPES, CAPTION_NODE_TYPES } from "@/lib/group-report/draft-constraints";
import { buildCaptionExtensions } from "./schema";

// The caption editor and validateCaptionDoc are two halves of one rulebook:
// whatever the editor can produce, the validator must accept. This pins the
// editor's node/mark set to the validator's allow-list, so adding a format to
// one side without the other fails here, not at the operator's save button.
describe("buildCaptionExtensions", () => {
  it("registers exactly the nodes and marks a caption may carry", () => {
    const schema = getSchema(buildCaptionExtensions());
    expect(new Set(Object.keys(schema.nodes))).toEqual(new Set(CAPTION_NODE_TYPES));
    expect(new Set(Object.keys(schema.marks))).toEqual(new Set(CAPTION_MARK_TYPES));
  });
});
