// SPDX-License-Identifier: AGPL-3.0-or-later
import { replaceShowers, stripTeal } from "@chatsuki/voice";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messageType } from "../chats/chat";
import { type Coming, useChats } from "../state/chats";
import { preprocessTeal, withoutHalfTag } from "../teal/mark";
import { displayPlainText } from "../teal/plainText";
import { setLook } from "../theme/look";
import { segmentsOf } from "../voice/segments";
import { useSpeaking } from "../voice/speaking";
import { showersIn } from "./find";
import { rain, useRain } from "./rain";
import { Shower, useShowers } from "./Shower";

const falling = () => [...useRain.getState().showers.values()].map((drops) => [...new Set(drops.map((d) => d.emoji))].join(""));
let calm = false;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: calm && query.includes("motion"), addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setLook({ shower: true });
  calm = false;
});

describe("the tag", () => {
  it("has one to five emojis, whole ones, whatever stands between them", () => {
    expect(showersIn("Yes! [sfx:emoji-shower 🔥 🦊,💖] and [SFX:emoji-shower 👩‍🚀🇯🇵👍🏽❤️✨🎉]")).toEqual([
      ["🔥", "🦊", "💖"],
      ["👩‍🚀", "🇯🇵", "👍🏽", "❤️", "✨"],
    ]);
  });
  it("is nothing without an emoji, and code in code", () => {
    expect(showersIn("[sfx:emoji-shower] [sfx:emoji-shower hearts] `[sfx:emoji-shower 🔥]`\n\n```\n[sfx:emoji-shower 🔥]\n```")).toEqual([]);
  });
  it("shows as its emojis, in the chat and as plain text", () => {
    expect(preprocessTeal("Yes! [sfx:emoji-shower 🔥🦊]")).toBe("Yes! 🔥🦊");
    expect(displayPlainText("Yes! [sfx:emoji-shower 🔥🦊]")).toBe("Yes! 🔥🦊");
    expect(preprocessTeal("`[sfx:emoji-shower 🔥]`")).toBe("`[sfx:emoji-shower 🔥]`");
  });
  it("isn't seen while only half of it is there", () => {
    const whole = "Yes! [sfx:emoji-shower 🔥🦊]";
    for (let n = 6; n < whole.length; n++) expect(withoutHalfTag(whole.slice(0, n))).toBe("Yes! ");
    expect(withoutHalfTag(whole)).toBe(whole);
  });
  it("isn't spoken", () => {
    expect(stripTeal("We did it! [sfx:emoji-shower 🔥🦊] At last.", 2)).toBe("We did it! At last.");
    expect(replaceShowers("[sfx:emoji-shower 🔥]", () => "")).toBe("");
    const pieces = segmentsOf("We really did it, at long last! [sfx:emoji-shower 🔥🦊]\n\nAnd now we are going to celebrate.\n\n[sfx:emoji-shower 🎉]", [], true, { mode: "sentence", roleplay: true });
    expect(pieces.map((p) => [p.spokenText, p.showers])).toEqual([
      ["We really did it, at long last!", 1],
      ["And now we are going to celebrate.", 1],
    ]);
  });
});

describe("the rain", () => {
  it("falls, each emoji in its own way, and is over", () => {
    rain(["🔥", "🦊"]);
    expect(falling()).toEqual(["🔥🦊"]);
    const [drops] = [...useRain.getState().showers.values()];
    expect(drops).toHaveLength(40);
    expect(new Set(drops!.map((d) => JSON.stringify(d.style))).size).toBe(40);
    vi.runAllTimers();
    expect(falling()).toEqual([]);
  });
  it("is a few that stand still for somebody who wants less motion", () => {
    calm = true;
    rain(["🔥"]);
    expect([...useRain.getState().showers.values()][0]).toHaveLength(4);
  });
  it("doesn't fall where it is turned off, nor without end", () => {
    setLook({ shower: false });
    rain(["🔥"]);
    expect(falling()).toEqual([]);
    setLook({ shower: true });
    for (let n = 0; n < 9; n++) rain(["🔥"]);
    expect(falling()).toHaveLength(2);
  });
});

describe("in a chat", () => {
  const Chat = () => {
    useShowers("c1");
    return <Shower />;
  };
  const comes = (text: string | null, id = "m1") =>
    act(() => useChats.setState({ coming: new Map(text === null ? [] : [["c1", { id, before: null, thinking: "", text, steps: [], checks: false } satisfies Coming]]) }));
  const isThere = (text: string) => act(() => useChats.setState({ messages: new Map([["m1", { ...messageType.fresh("m1"), chat: "c1", by: "persona", text }]]) }));
  beforeEach(() => {
    useChats.setState({ coming: new Map(), messages: new Map() });
    useSpeaking.setState({ chat: null, message: null });
  });

  it("falls once while the answer comes, and not again when it is there", () => {
    const { container } = render(<Chat />);
    comes("");
    comes("Yes! [sfx:emoji-sh");
    expect(falling()).toEqual([]);
    comes("Yes! [sfx:emoji-shower 🔥]");
    comes("Yes! [sfx:emoji-shower 🔥] So");
    isThere("Yes! [sfx:emoji-shower 🔥] So.");
    comes(null);
    expect(falling()).toEqual(["🔥"]);
    expect(container.querySelector("[aria-hidden]")!.textContent).toContain("🔥");
  });
  it("falls too when it stood in the last words, which came with the message", () => {
    render(<Chat />);
    comes("Yes!");
    isThere("Yes! [sfx:emoji-shower 🔥]");
    comes(null);
    expect(falling()).toEqual(["🔥"]);
  });
  it("doesn't fall for what was there before", () => {
    isThere("Yes! [sfx:emoji-shower 🔥]");
    comes("Yes! [sfx:emoji-shower 🔥]", "m2");
    render(<Chat />);
    comes("Yes! [sfx:emoji-shower 🔥] So", "m2");
    expect(falling()).toEqual([]);
  });
  it("leaves it to the voice when the answer is read aloud", () => {
    render(<Chat />);
    act(() => useSpeaking.setState({ chat: "c1", message: null }));
    comes("");
    comes("Yes! [sfx:emoji-shower 🔥]");
    expect(falling()).toEqual([]);
  });
});
