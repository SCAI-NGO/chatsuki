// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { bareFormula, withPlainMaths } from "./maths";

it.each([
  ["within a line", "So \\(a^2\\) and $b$ hold.", "So $$a^2$$ and $$b$$ hold."],
  ["on a line of its own", "Then\n\\[ x = 1 \\]\nholds", "Then\n$$\nx = 1\n$$\nholds"],
  ["over several lines", "$$\na \\\\[5pt]\nb\n$$", "$$\na \\\\[5pt]\nb\n$$"],
  ["one line between two dollars", "$$x$$", "$$\nx\n$$"],
  ["two dollars in a sentence", "Here $$x$$ is", "Here $$x$$ is"],
  ["a block in a sentence", "Then \\[x\\] holds", "Then \n$$\nx\n$$\n holds"],
  ["in a list", "1. \\[x\\]", "1. \n   $$\n   x\n   $$"],
  ["in a quote", "> \\[x\\]", "> $$\n> x\n> $$"],
  ["in a table", "| \\[x\\] | 1 |", "| $$x$$ | 1 |"],
  ["still coming", "So \\[ x = ", "So \\[ x = "],
])("reads formulas %s", (_, text, plain) => {
  expect(withPlainMaths(text)).toBe(plain);
});

it.each(["It costs $5 and I have $10.", "$5–$10", "US$5, CA$6", "echo $HOME/$USER", "\\$x\\$", "Run `$a$` or ``\\(b\\)``.", "```sh\necho \\(x\\) $y$\n```", "~~~\n$x$", "> ```\n> $x$\n> ```", "nothing"])("leaves %j alone", (text) => {
  expect(withPlainMaths(text)).toBe(text);
});

it("goes on after code", () => {
  expect(withPlainMaths("```\n$x$\n```\n$y$ and `$z$` and $w$")).toBe("```\n$x$\n```\n$$y$$ and `$z$` and $$w$$");
});

it("takes the signs off a formula", () => {
  expect(["$$ x $$", "\\[x\\]", "\\(x\\)", "$x$", " x ", "$"].map(bareFormula)).toEqual(["x", "x", "x", "x", "x", "$"]);
});
