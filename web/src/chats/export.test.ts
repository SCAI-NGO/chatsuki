// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from "vitest";
import { firstWords } from "./bookmark";
import { type Message, messageType } from "./chat";
import { asMarkdown, fileNameFor } from "./export";

const say = (by: Message["by"], text: string, at: Date, more: Partial<Message> = {}): Message => ({ ...messageType.fresh(crypto.randomUUID()), by, text, createdAt: at.getTime(), ...more });
const words = { title: 'Rice: "why"', persona: "Ren", you: "You", ends: { stopped: "Stopped here.", length: "Cut off.", failed: "Broke." } };

it("writes a chat as Markdown, by days", () => {
  const path = [
    say("user", "Look", new Date(2026, 10, 18, 9, 5), { files: [{ name: "a.md", text: "secret" }] }),
    say("persona", "**Yes** [laugh]", new Date(2026, 10, 18, 9, 6), { thinking: "Hm" }),
    say("user", "And?", new Date(2026, 10, 19, 0, 1)),
    say("persona", "Wel", new Date(2026, 10, 19, 0, 2), { end: "stopped" }),
  ];
  expect(asMarkdown(path, words, new Date(2026, 10, 20, 8, 0).getTime())).toBe(`---
title: "Rice: \\"why\\""
persona: "Ren"
started: 2026-11-18 09:05
exported: 2026-11-20 08:00
---

# Rice: "why"

## Wednesday, 18 November 2026

**You** · 09:05

*[a.md]*

Look

**Ren** · 09:06

**Yes** 😄

## Thursday, 19 November 2026

**You** · 00:01

And?

**Ren** · 00:02

Wel

*[Stopped here.]*
`);
});

it("names the file by the title", () => {
  const at = new Date(2026, 0, 2).getTime();
  expect(fileNameFor("Café: rice / noodles?", at)).toBe("café-rice-noodles-2026-01-02.md");
  expect(fileNameFor("…", at)).toBe("chat-2026-01-02.md");
  expect(fileNameFor("米の炊き方", at)).toBe("米の炊き方-2026-01-02.md");
});

it("calls a message by its first words, without Markdown's signs", () => {
  expect(firstWords({ by: "persona", text: "\n---\n## **Rice**\nMore", files: [], pictures: [] })).toBe("Rice");
  expect(firstWords({ by: "persona", text: "The **red** lamp, see [the `list`](https://x.y) and snake_case", files: [], pictures: [] })).toBe("The red lamp, see the list and snake_case");
  expect(firstWords({ by: "persona", text: "", files: [{ name: "a.md", text: "" }], pictures: [] })).toBe("a.md");
  expect(firstWords({ by: "persona", text: "", files: [], pictures: [] })).toBe("…");
});
