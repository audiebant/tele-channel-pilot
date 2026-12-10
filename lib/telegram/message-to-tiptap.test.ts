import { describe, it, expect } from "vitest";
import { messageToTiptapDoc, type TgEntity } from "./message-to-tiptap";
import { tiptapToHtml, tiptapToPlainText } from "./html-serializer";

// Round-trip helper: message -> doc -> the HTML that would be sent on edit.
const html = (text: string, entities: TgEntity[] = []) =>
  tiptapToHtml(messageToTiptapDoc(text, entities));
const ent = (type: string, offset: number, length: number, extra: Partial<TgEntity> = {}): TgEntity => ({
  type,
  offset,
  length,
  ...extra,
});

describe("messageToTiptapDoc — plain text", () => {
  it("makes one paragraph per line and keeps blank lines", () => {
    expect(html("a\n\nb")).toBe("a\n\nb");
  });

  it("escapes HTML-significant characters", () => {
    expect(html("a & b < c")).toBe("a &amp; b &lt; c");
  });

  it("returns a single empty paragraph for empty text", () => {
    expect(messageToTiptapDoc("")).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });
});

describe("messageToTiptapDoc — inline entities", () => {
  it("maps each round-trippable entity to its mark", () => {
    expect(
      html("biusc", [
        ent("bold", 0, 1),
        ent("italic", 1, 1),
        ent("underline", 2, 1),
        ent("strikethrough", 3, 1),
        ent("code", 4, 1),
      ]),
    ).toBe("<b>b</b><i>i</i><u>u</u><s>s</s><code>c</code>");
    expect(html("x", [ent("spoiler", 0, 1)])).toBe('<span class="tg-spoiler">x</span>');
  });

  it("links text_link, url and mention entities", () => {
    expect(html("click", [ent("text_link", 0, 5, { url: "https://a.b" })])).toBe(
      '<a href="https://a.b">click</a>',
    );
    expect(html("https://a.b", [ent("url", 0, 11)])).toBe('<a href="https://a.b">https://a.b</a>');
    expect(html("@bob hi", [ent("mention", 0, 4)])).toBe('<a href="https://t.me/bob">@bob</a> hi');
  });

  it("stacks overlapping entities as marks on the same text", () => {
    expect(html("xy", [ent("bold", 0, 2), ent("italic", 1, 1)])).toBe("<b>x</b><i><b>y</b></i>");
  });

  it("keeps a link whole when an overlapping entity splits it", () => {
    expect(html("@bob x", [ent("mention", 0, 4), ent("bold", 1, 3)])).toBe(
      '<a href="https://t.me/bob">@</a><b><a href="https://t.me/bob">bob</a></b> x',
    );
    expect(html("https://a.b", [ent("url", 0, 11), ent("bold", 0, 5)])).toBe(
      '<b><a href="https://a.b">https</a></b><a href="https://a.b">://a.b</a>',
    );
  });

  it("applies an entity spanning a line break to both lines", () => {
    expect(html("a\nb", [ent("bold", 0, 3)])).toBe("<b>a</b>\n<b>b</b>");
  });

  it("keeps entity types the serializer cannot express as plain text", () => {
    expect(html("#tag 😀", [ent("hashtag", 0, 4), ent("custom_emoji", 5, 2)])).toBe("#tag 😀");
  });

  it("slices by UTF-16 code units, so emoji before an entity do not shift it", () => {
    expect(html("😀ab", [ent("bold", 2, 2)])).toBe("😀<b>ab</b>");
  });

  it("ignores zero-length and link entities without a url", () => {
    expect(html("ab", [ent("bold", 0, 0), ent("text_link", 0, 2)])).toBe("ab");
  });

  it("never emits an empty text node, even for entities past the end of the text", () => {
    const doc = messageToTiptapDoc("ab", [ent("pre", 50, 5), ent("bold", 1, 9)]);
    expect(JSON.stringify(doc)).not.toContain('"text":""');
    expect(tiptapToHtml(doc)).toBe("a<b>b</b>");
  });
});

describe("messageToTiptapDoc — pre blocks", () => {
  it("turns a multi-line pre into one codeBlock, escaped, hard breaks inside", () => {
    expect(html("x\na < b\nc\ny", [ent("pre", 2, 7)])).toBe(
      "x\n<pre><code>a &lt; b\nc</code></pre>\ny",
    );
  });

  it("keeps blank lines around a code block", () => {
    expect(html("a\n\n<c>\n\nb", [ent("pre", 3, 3)])).toBe(
      "a\n\n<pre><code>&lt;c&gt;</code></pre>\n\nb",
    );
  });

  it("keeps the plain text identical to the message body", () => {
    const text = "line\n<b> & stuff\n\nx\ny";
    const doc = messageToTiptapDoc(text, [ent("pre", 18, 1), ent("bold", 5, 3)]);
    expect(tiptapToPlainText(doc)).toBe(text);
  });
});
