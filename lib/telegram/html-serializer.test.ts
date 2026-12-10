import { describe, it, expect } from "vitest";
import { tiptapToHtml, tiptapToPlainText, type TiptapDoc, type TiptapNode, type TiptapMark } from "./html-serializer";

const doc = (...content: TiptapNode[]): TiptapDoc => ({ type: "doc", content });
const text = (t: string, marks?: TiptapMark[]): TiptapNode => ({ type: "text", text: t, marks });
const p = (...nodes: TiptapNode[]): TiptapNode => ({ type: "paragraph", content: nodes });

describe("tiptapToHtml — marks", () => {
  it("maps each whitelist mark to its tag", () => {
    const d = doc(
      p(text("b", [{ type: "bold" }])),
      p(text("i", [{ type: "italic" }])),
      p(text("u", [{ type: "underline" }])),
      p(text("s", [{ type: "strike" }])),
      p(text("c", [{ type: "code" }])),
    );
    expect(tiptapToHtml(d)).toBe("<b>b</b>\n<i>i</i>\n<u>u</u>\n<s>s</s>\n<code>c</code>");
  });

  it("maps link and tgSpoiler", () => {
    const d = doc(
      p(text("link", [{ type: "link", attrs: { href: "https://t.me/abc" } }])),
      p(text("spoiler", [{ type: "tgSpoiler" }])),
    );
    expect(tiptapToHtml(d)).toBe(
      '<a href="https://t.me/abc">link</a>\n<span class="tg-spoiler">spoiler</span>',
    );
  });

  it("nests multiple marks (later mark wraps outermost)", () => {
    const d = doc(p(text("x", [{ type: "bold" }, { type: "italic" }])));
    expect(tiptapToHtml(d)).toBe("<i><b>x</b></i>");
  });
});

describe("tiptapToHtml — escaping & structure", () => {
  it("escapes & < > in text", () => {
    const d = doc(p(text("a & b < c > d")));
    expect(tiptapToHtml(d)).toBe("a &amp; b &lt; c &gt; d");
  });

  it("escapes quotes and & in href", () => {
    const d = doc(p(text("x", [{ type: "link", attrs: { href: 'a"&b' } }])));
    expect(tiptapToHtml(d)).toBe('<a href="a&quot;&amp;b">x</a>');
  });

  it("joins paragraphs with newline", () => {
    const d = doc(p(text("one")), p(text("two")));
    expect(tiptapToHtml(d)).toBe("one\ntwo");
  });

  it("renders hardBreak as a newline — Telegram's HTML has no <br>", () => {
    const d = doc(p(text("a"), { type: "hardBreak" }, text("b")));
    expect(tiptapToHtml(d)).toBe("a\nb");
    // A hard break that stands alone is an empty line.
    expect(tiptapToHtml(doc(p({ type: "hardBreak" })))).toBe("\n");
  });

  it("emits no tag outside Telegram's set, whatever the doc", () => {
    const d = doc(
      p({ type: "hardBreak" }, text("a", [{ type: "bold" }, { type: "link", attrs: { href: "https://t.me/x" } }])),
      p({ type: "hardBreak" }),
      p(text("s", [{ type: "tgSpoiler" }])),
      { type: "codeBlock", content: [text("l1"), { type: "hardBreak" }, text("l2")] },
    );
    const tags = new Set([...tiptapToHtml(d).matchAll(/<\/?([a-z-]+)/g)].map((m) => m[1]));
    expect([...tags].sort()).toEqual(["a", "b", "code", "pre", "span"]);
  });

  it("renders codeBlock as <pre><code>", () => {
    const d = doc({ type: "codeBlock", content: [text("line1"), { type: "hardBreak" }, text("line2")] });
    expect(tiptapToHtml(d)).toBe("<pre><code>line1\nline2</code></pre>");
  });

  it("ignores unknown marks", () => {
    const d = doc(p(text("x", [{ type: "banana" } as unknown as { type: string }])));
    expect(tiptapToHtml(d)).toBe("x");
  });
});

describe("tiptapToPlainText — length", () => {
  it("counts only text, ignores tags", () => {
    const d = doc(p(text("hello", [{ type: "bold" }])));
    expect(tiptapToPlainText(d)).toBe("hello");
  });

  it("counts emoji surrogate pairs by UTF-16 units (matches Telegram)", () => {
    // 🇺🇸 is two code points, each a surrogate pair -> 4 UTF-16 units total.
    const d = doc(p(text("🇺🇸")));
    expect(tiptapToPlainText(d).length).toBe(4);
  });

  it("counts CJK as 1 each", () => {
    const d = doc(p(text("你好世界")));
    expect(tiptapToPlainText(d).length).toBe(4);
  });

  it("joins paragraphs with newline", () => {
    const d = doc(p(text("one")), p(text("two")));
    expect(tiptapToPlainText(d)).toBe("one\ntwo");
    expect(tiptapToPlainText(d).length).toBe(7);
  });
});
