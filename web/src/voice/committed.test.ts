// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { committedLength } from "./committed";
import { segmentsOf } from "./segments";

describe("committedLength", () => {
  it("commits nothing while the first paragraph is still open", () => {
    expect(committedLength("The fog rolled in")).toBe(0);
  });
  it("commits a paragraph once a blank line closes it", () => {
    const t = "Para one is done.\n\nPara two stil";
    const len = committedLength(t);
    expect(t.slice(0, len)).toContain("Para one is done.");
    expect(t.slice(0, len)).not.toContain("Para two");
  });
  it("commits nothing inside an unterminated code fence", () => {
    const t = "Intro line.\n\n```ts\nconst x = 1";
    const len = committedLength(t);
    expect(t.slice(0, len)).toContain("Intro line.");
    expect(t.slice(0, len)).not.toContain("const x");
  });
  it("does not commit an open paragraph that merely ends with a newline", () => {
    expect(committedLength("First line.\nSecond line still in same paragraph.\n")).toBe(0);
  });
  it("includes the full blank-line separator in the committed prefix", () => {
    const t = "Done para.\n\nOpen";
    expect("Done para.\n\n".length).toBe(committedLength(t));
  });
  it("still commits a paragraph terminated by a blank line at end of text", () => {
    const t = "Para.\n\n";
    expect(committedLength(t)).toBe(t.length);
  });
});

describe("the pieces of an answer that still comes", () => {
  const opts = { mode: "paragraph" as const, roleplay: false };
  const step = (at: number) => ({ at }) as never;

  it("are none before the first blank line", () => {
    expect(segmentsOf("still typing the first line", [], false, opts)).toEqual([]);
    expect(segmentsOf("still typing the first line", [], true, opts)).toHaveLength(1);
  });

  it("stay as they are when more comes", () => {
    const early = segmentsOf("First one done.\n\nSecond gro", [], false, opts);
    const later = segmentsOf("First one done.\n\nSecond growing more.\n\nThird", [], false, opts);
    expect(early.map((s) => s.spokenText)).toEqual(["First one done."]);
    expect(later.slice(0, 1)).toEqual(early);
  });

  it("are finished where the persona used a tool", () => {
    const text = "Let me look that up.It is an old pier.";
    const found = segmentsOf(text, [step(20)], false, opts);
    expect(found.map((s) => s.spokenText)).toEqual(["Let me look that up."]);
    expect(segmentsOf(text, [step(20)], true, opts).map((s) => s.segmentId)).toEqual(["0:0", "1:0"]);
  });
});
