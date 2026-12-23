// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { type Edit, formatState, type Inline, setHeading, toggleBlock, toggleCodeBlock, toggleInline } from "./format";

/** `text` with `|` as the caret, or `«` … `»` as the selection, as the value and the selection it stands for. */
function at(text: string): { value: string; start: number; end: number } {
  const caret = text.includes("«") ? -1 : text.indexOf("|");
  if (caret >= 0) return { value: text.slice(0, caret) + text.slice(caret + 1), start: caret, end: caret };
  const open = text.indexOf("«");
  const close = text.indexOf("»");
  return { value: text.slice(0, open) + text.slice(open + 1, close) + text.slice(close + 1), start: open, end: close - 1 };
}

/** The edit applied, written back with the caret or the selection in the same notation. */
function shown(value: string, edit: Edit): string {
  const after = value.slice(0, edit.start) + edit.text + value.slice(edit.end);
  if (edit.selStart === edit.selEnd) return after.slice(0, edit.selStart) + "|" + after.slice(edit.selStart);
  return after.slice(0, edit.selStart) + "«" + after.slice(edit.selStart, edit.selEnd) + "»" + after.slice(edit.selEnd);
}

const run = (text: string, f: (value: string, start: number, end: number) => Edit) => {
  const { value, start, end } = at(text);
  return shown(value, f(value, start, end));
};

const inline = (kind: Inline) => (v: string, s: number, e: number) => toggleInline(v, s, e, kind);

describe("toggleInline", () => {
  const marks: [Inline, string][] = [
    ["bold", "**"],
    ["italic", "*"],
    ["strike", "~~"],
    ["code", "`"],
  ];

  it.each(marks)("wraps the selection in %s and keeps it selected", (kind, m) => {
    expect(run("say «hello» now", inline(kind))).toBe(`say ${m}«hello»${m} now`);
  });

  it.each(marks)("takes %s off again, the text as it was", (kind, m) => {
    expect(run(`say ${m}«hello»${m} now`, inline(kind))).toBe("say «hello» now");
  });

  it.each(marks)("wraps the word under the caret in %s", (kind, m) => {
    expect(run("say hel|lo now", inline(kind))).toBe(`say ${m}hel|lo${m} now`);
  });

  it.each(marks)("puts empty %s markers at a caret outside a word, the caret between them", (kind, m) => {
    expect(run("say | now", inline(kind))).toBe(`say ${m}|${m} now`);
  });

  it("takes bold off anywhere inside the span, not only around the word", () => {
    expect(run("a **hello wo|rld** b", inline("bold"))).toBe("a hello wo|rld b");
  });

  it("takes bold off when the selection holds the markers too", () => {
    expect(run("a «**hello**» b", inline("bold"))).toBe("a «hello» b");
  });

  it("leaves the spaces at the selection's edges outside the markers", () => {
    expect(run("a« hello »b", inline("bold"))).toBe("a **«hello»** b");
  });

  it("stacks italic on bold and takes either off on its own", () => {
    const both = run("**hel|lo**", inline("italic"));
    expect(both).toBe("***hel|lo***");
    expect(run(both, inline("bold"))).toBe("*hel|lo*");
    expect(run(both, inline("italic"))).toBe("**hel|lo**");
  });

  it("wraps each line of a selection over several lines", () => {
    expect(run("«one\ntwo»", inline("bold"))).toBe("**«one**\n**two»**");
    expect(run("**«one**\n**two»**", inline("bold"))).toBe("«one\ntwo»");
  });

  it("leaves a line's first signs outside, so that an item stays an item", () => {
    expect(run("«- one\n- [ ] two\n> three\n## four»", inline("bold"))).toBe("- **«one**\n- [ ] **two**\n> **three**\n## **four»**");
    expect(run("«- **one**»", inline("bold"))).toBe("«- one»");
  });

  it("round-trips: twice is the text unchanged, byte for byte", () => {
    for (const text of ["x «a b» y", "x a|b y", "x | y", "«é ü»", "> quoted «word»", "- [ ] task «word»"])
      for (const [kind] of marks) expect(run(run(text, inline(kind)), inline(kind))).toBe(text);
  });
});

describe("formatState", () => {
  const state = (text: string) => {
    const { value, start, end } = at(text);
    return formatState(value, start, end);
  };

  it("names the inline formats around the caret", () => {
    expect([...state("a **b ~~c|~~** d").inline].sort()).toEqual(["bold", "strike"]);
    expect([...state("a *b|* c").inline]).toEqual(["italic"]);
    expect([...state("a `b|` c").inline]).toEqual(["code"]);
    expect([...state("a b| c").inline]).toEqual([]);
  });

  it("doesn't take a single star or an underscore in a word for italic", () => {
    expect([...state("2 * 3 = 6|").inline]).toEqual([]);
    expect([...state("snake_ca|se_name").inline]).toEqual([]);
    expect([...state("an _ita|lic_ word").inline]).toEqual(["italic"]);
  });

  it("doesn't read markers inside inline code", () => {
    expect([...state("`**no|t**`").inline]).toEqual(["code"]);
  });

  it("follows the line's heading level", () => {
    expect(state("## Tit|le").heading).toBe(2);
    expect(state("###### x|").heading).toBe(6);
    expect(state("plain|").heading).toBe(0);
    expect(state("#hashtag|").heading).toBe(0);
  });

  it("names the line's block", () => {
    expect(state("- it|em").block).toBe("bullet");
    expect(state("  * it|em").block).toBe("bullet");
    expect(state("3. it|em").block).toBe("numbered");
    expect(state("- [x] do|ne").block).toBe("task");
    expect(state("> - in a quote|").block).toBe("bullet");
    expect(state("> a quote|").quote).toBe(true);
    expect(state("plain|").block).toBeNull();
  });

  it("knows a code block", () => {
    expect(state("```\nco|de\n```").codeBlock).toBe(true);
    expect(state("```\ncode\n```\nafter|").codeBlock).toBe(false);
  });
});

describe("setHeading", () => {
  const to = (level: number) => (v: string, s: number, e: number) => setHeading(v, s, e, level);

  it("makes a paragraph a heading, the caret staying in the text", () => {
    expect(run("Tit|le", to(2))).toBe("## Tit|le");
  });

  it("changes a heading's level", () => {
    expect(run("## Tit|le", to(4))).toBe("#### Tit|le");
    expect(run("### Tit|le", to(1))).toBe("# Tit|le");
  });

  it("makes a heading a paragraph again, by Paragraph or by its own level", () => {
    expect(run("## Tit|le", to(0))).toBe("Tit|le");
    expect(run("## Tit|le", to(2))).toBe("Tit|le");
  });

  it("leaves a #tag at the line's start alone", () => {
    expect(run("#tag he|re", to(1))).toBe("# #tag he|re");
  });
});

describe("toggleBlock", () => {
  it("makes lines a list and plain again", () => {
    expect(run("it|em", (v, s, e) => toggleBlock(v, s, e, "bullet"))).toBe("- it|em");
    expect(run("- it|em", (v, s, e) => toggleBlock(v, s, e, "bullet"))).toBe("it|em");
  });

  it("numbers the lines of a selection from 1", () => {
    expect(run("«a\nb\nc»", (v, s, e) => toggleBlock(v, s, e, "numbered"))).toBe("«1. a\n2. b\n3. c»");
    expect(run("«1. a\n2. b\n3. c»", (v, s, e) => toggleBlock(v, s, e, "numbered"))).toBe("«a\nb\nc»");
  });

  it("turns one kind of list into another", () => {
    expect(run("- it|em", (v, s, e) => toggleBlock(v, s, e, "task"))).toBe("- [ ] it|em");
    expect(run("- [x] it|em", (v, s, e) => toggleBlock(v, s, e, "numbered"))).toBe("1. it|em");
    expect(run("- [ ] it|em", (v, s, e) => toggleBlock(v, s, e, "task"))).toBe("it|em");
  });

  it("keeps a list's indent and a quote around it", () => {
    expect(run("  it|em", (v, s, e) => toggleBlock(v, s, e, "bullet"))).toBe("  - it|em");
    expect(run("> it|em", (v, s, e) => toggleBlock(v, s, e, "bullet"))).toBe("> - it|em");
  });

  it("leaves blank lines of a selection blank", () => {
    expect(run("«a\n\nb»", (v, s, e) => toggleBlock(v, s, e, "bullet"))).toBe("«- a\n\n- b»");
  });

  it("quotes and unquotes, empty lines included, so the quote stays one", () => {
    expect(run("«a\n\nb»", (v, s, e) => toggleBlock(v, s, e, "quote"))).toBe("«> a\n> \n> b»");
    expect(run("«> a\n> \n> b»", (v, s, e) => toggleBlock(v, s, e, "quote"))).toBe("«a\n\nb»");
  });
});

describe("toggleCodeBlock", () => {
  it("fences the lines touched, and an empty line with the caret inside", () => {
    expect(run("«a\nb»", toggleCodeBlock)).toBe("```\n«a\nb»\n```");
    expect(run("|", toggleCodeBlock)).toBe("```\n|\n```");
  });

  it("takes the fences off again", () => {
    expect(run("x\n```\nco|de\n```\ny", toggleCodeBlock)).toBe("x\nco|de\ny");
  });
});
