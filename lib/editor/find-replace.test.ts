import { describe, it, expect } from "vitest";
import { countText, replaceText } from "./find-replace";
import type { TiptapDoc, TiptapMark, TiptapNode } from "@/lib/telegram/html-serializer";

const doc = (...content: TiptapNode[]): TiptapDoc => ({ type: "doc", content });
const p = (...content: TiptapNode[]): TiptapNode =>
  content.length ? { type: "paragraph", content } : { type: "paragraph" };
const t = (text: string, marks?: TiptapMark[]): TiptapNode => ({ type: "text", text, marks });
const bold = (): TiptapMark[] => [{ type: "bold" }];
const link = (href: string): TiptapMark[] => [{ type: "link", attrs: { href } }];

describe("replaceText — one run", () => {
  it("replaces every occurrence", () => {
    // Literal: the space that already followed each match is not swallowed.
    const before = doc(p(t("综合 5，综合 6，综合 7")));
    const { doc: after, count } = replaceText(before, "综合", " ");
    expect(count).toBe(3);
    expect(after).toEqual(doc(p(t("  5，  6，  7"))));
  });

  it("treats the search as text, not a pattern", () => {
    const d = doc(p(t("a.b axb a+b (c) [d]")));
    expect(replaceText(d, "a.b", "X").count).toBe(1);
    expect(replaceText(d, "(c)", "X").count).toBe(1);
    expect(replaceText(d, "[d]", "X").count).toBe(1);
    expect(replaceText(d, "a+b", "X").count).toBe(1);
  });

  it("inserts the replacement literally ($& is not the match)", () => {
    const d = doc(p(t("ab")));
    expect(replaceText(d, "a", "$&").doc).toEqual(doc(p(t("$&b"))));
  });

  it("counts overlapping matches once (leftmost wins)", () => {
    const d = doc(p(t("aaa")));
    const { doc: after, count } = replaceText(d, "aa", "b");
    expect(count).toBe(1);
    expect(after).toEqual(doc(p(t("ba"))));
  });

  it("matches case-insensitively unless told otherwise", () => {
    const d = doc(p(t("Abc ABC abc")));
    expect(countText(d, "abc")).toBe(3);
    expect(countText(d, "abc", { caseSensitive: true })).toBe(1);
    expect(replaceText(d, "abc", "x", { caseSensitive: true }).doc).toEqual(doc(p(t("Abc ABC x"))));
  });

  it("ignores an empty search and returns the same doc", () => {
    const d = doc(p(t("x")));
    expect(replaceText(d, "", "y")).toEqual({ doc: d, count: 0 });
  });

  it("keeps emoji (surrogate pairs) intact", () => {
    const d = doc(p(t("🇺🇸综合🇺🇸")));
    expect(replaceText(d, "综合", " ")).toEqual({ doc: doc(p(t("🇺🇸 🇺🇸"))), count: 1 });
  });
});

describe("replaceText — runs and marks", () => {
  it("leaves the marks of the neighbours alone", () => {
    const d = doc(p(t("甲", bold()), t("综合"), t("乙", link("https://t.me/x"))));
    expect(replaceText(d, "综合", " ").doc).toEqual(
      doc(p(t("甲", bold()), t(" "), t("乙", link("https://t.me/x")))),
    );
  });

  it("replacement inside a marked run keeps that mark", () => {
    const d = doc(p(t("甲 综合 乙", bold())));
    expect(replaceText(d, "综合", "丙").doc).toEqual(doc(p(t("甲 丙 乙", bold()))));
  });

  it("a match straddling two runs is replaced and wears the first char's marks", () => {
    const d = doc(p(t("综", bold()), t("合 x")));
    const { doc: after, count } = replaceText(d, "综合", "AB");
    expect(count).toBe(1);
    expect(after).toEqual(doc(p(t("AB", bold()), t(" x"))));
  });

  it("merges neighbours that share marks, and only those", () => {
    const d = doc(p(t("a "), t("综合"), t(" b")));
    expect(replaceText(d, "综合", "X").doc).toEqual(doc(p(t("a X b"))));

    const kept = doc(p(t("a", bold()), t("综合"), t("b", bold()), t("综合"), t("c")));
    expect(replaceText(kept, "综合", "").doc).toEqual(doc(p(t("ab", bold()), t("c"))));
  });

  it("never emits an empty text node", () => {
    const d = doc(p(t("前", bold()), t("综合")));
    expect(replaceText(d, "综合", "").doc).toEqual(doc(p(t("前", bold()))));

    const only = doc(p(t("综合")));
    expect(replaceText(only, "综合", "").doc).toEqual(doc(p()));
  });

  it("replaces inside link text, never inside the href", () => {
    const d = doc(p(t("综合", link("https://t.me/综合"))));
    expect(replaceText(d, "综合", "x").doc).toEqual(doc(p(t("x", link("https://t.me/综合")))));
    expect(countText(d, "t.me")).toBe(0);
  });
});

describe("replaceText — structure", () => {
  it("a newline in the replacement becomes a hard break", () => {
    const d = doc(p(t("a|b")));
    expect(replaceText(d, "|", "\n").doc).toEqual(doc(p(t("a"), { type: "hardBreak" }, t("b"))));
  });

  it("a newline in the search matches a hard break", () => {
    const d = doc(p(t("a"), { type: "hardBreak" }, t("b")));
    expect(countText(d, "a\nb")).toBe(1);
    expect(replaceText(d, "\n", "").doc).toEqual(doc(p(t("ab"))));
  });

  it("does not match across blocks", () => {
    const d = doc(p(t("综合")), p(t("综合")));
    expect(countText(d, "综合\n综合")).toBe(0);
  });

  it("replaces inside code blocks", () => {
    const d = doc({ type: "codeBlock", content: [t("l1"), { type: "hardBreak" }, t("l2")] });
    expect(replaceText(d, "l", "x").doc).toEqual(
      doc({ type: "codeBlock", content: [t("x1"), { type: "hardBreak" }, t("x2")] }),
    );
  });

  it("descends into container blocks", () => {
    const inner = p(t("综合"));
    const d = doc({ type: "blockquote", content: [inner] });
    const { doc: after, count } = replaceText(d, "综合", "x");
    expect(count).toBe(1);
    expect(after).toEqual(doc({ type: "blockquote", content: [p(t("x"))] }));
  });

  it("an inline it cannot look into is a barrier, and survives in place", () => {
    const mention: TiptapNode = { type: "mention", attrs: { id: "7" } };
    const d = doc(p(t("综"), mention, t("合 综合")));
    const { doc: after, count } = replaceText(d, "综合", "x");
    expect(count).toBe(1);
    expect(after).toEqual(doc(p(t("综"), mention, t("合 x"))));
  });

  it("keeps node attrs", () => {
    const d = doc({ type: "paragraph", attrs: { textAlign: "center" }, content: [t("综合")] });
    expect(replaceText(d, "综合", "x").doc).toEqual({
      type: "doc",
      content: [{ type: "paragraph", attrs: { textAlign: "center" }, content: [t("x")] }],
    });
  });

  it("only blocks with a match are rebuilt; the input is never mutated", () => {
    const untouched = p(t("没有"));
    const hit = p(t("综合"));
    const before = doc(untouched, hit, p());
    Object.freeze(untouched.content);
    Object.freeze(untouched);
    Object.freeze(hit.content);
    Object.freeze(hit);
    Object.freeze(before.content);
    Object.freeze(before);

    const { doc: after, count } = replaceText(before, "综合", " ");
    expect(count).toBe(1);
    expect(after.content?.[0]).toBe(untouched);
    expect(after.content?.[2]).toBe(before.content?.[2]);
    expect(after.content?.[1]).not.toBe(hit);
    expect(after.content?.[1]).toEqual(p(t(" ")));
    expect(hit).toEqual(p(t("综合")));
  });

  it("returns the very same doc when nothing matches", () => {
    const d = doc(p(t("abc")));
    expect(replaceText(d, "zzz", "!")).toEqual({ doc: d, count: 0 });
  });

  it("countText agrees with replaceText", () => {
    const d = doc(p(t("综合 5")), p(t("没有")), p(t("综合综合")));
    expect(countText(d, "综合")).toBe(replaceText(d, "综合", "").count);
    expect(countText(d, "综合")).toBe(3);
  });
});
