// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { endingOf, joined } from "./endings";

describe("endingOf", () => {
  it.each([
    "What should I drink with that?",
    "Tell me something nice.",
    "Komm doch einfach mit.",
    "Ruf mich bitte an.",
    "Und?",
    "明日は晴れですか？",
    "Je suis en route.",
    "Это всё.",
  ])("hears the end of %s", (said) => expect(endingOf(said)).toBe("done"));

  it.each([
    "something quick, and",
    "Ich brauche noch Milch und.",
    "Das ist, ähm.",
    "I was thinking...",
    "First the milk,",
    "Je voudrais partir parce que",
    "Quiero ir, pero",
    "Я хотів, але.",
    "Искам, защото",
    "行きたいんですけど",
    "가고 싶은데 그리고",
    "我想去，但是",
    "Ninataka kwenda lakini",
  ])("waits after %s", (said) => expect(endingOf(said)).toBe("open"));

  it("takes the usual time where nothing tells", () => {
    expect(endingOf("some words without an end")).toBe("unsure");
    expect(endingOf("  ")).toBe("unsure");
  });
});

describe("joined", () => {
  it("makes one text of the pieces", () => {
    expect(joined(["Something to cook that is quick, and, um...", "...doesn't need an oven."])).toBe("Something to cook that is quick, and, um doesn't need an oven.");
    expect(joined(["What should I drink with that?", " ", "Oh, and nothing with alcohol."])).toBe("What should I drink with that? Oh, and nothing with alcohol.");
    expect(joined([])).toBe("");
  });
});
