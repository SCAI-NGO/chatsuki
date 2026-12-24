// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { TEAL_EXPRESSION_PROMPT } from "@chatsuki/voice";
import { describe, expect, it } from "vitest";
import { newPersona, type Persona } from "../personas/persona";
import { composeInstructions } from "./compose";
import * as texts from "./texts";

const general = { instructions: "ANSWER BRIEFLY", aboutMe: "I KEEP HENS" };
const persona = (change: Partial<Persona> = {}): Persona => ({ ...newPersona(), name: "Ilse", instructions: "YOU ARE ILSE", ...change });
const order = (text: string, ...parts: string[]) => parts.map((p) => text.indexOf(p));

describe("the instructions", () => {
  it("speaks of the emoji shower only where it can fall", () => {
    expect(composeInstructions(persona(), general)).not.toContain("emoji-shower");
    expect(composeInstructions(persona(), general, "", true)).toContain("[sfx:emoji-shower");
  });
  it("say what a new persona's switches say: tonality and time on, adult and roleplay off", () => {
    const text = composeInstructions(persona(), general);
    expect(text).toBe([texts.tonality, "ANSWER BRIEFLY", TEAL_EXPRESSION_PROMPT, "YOU ARE ILSE", "I KEEP HENS", texts.timeStamps, texts.adultsOnly].join("\n\n"));
  });

  it("put the roleplay's rules directly before the character", () => {
    const text = composeInstructions(persona({ adult: true, roleplay: true }), general);
    const at = order(text, texts.tonality, texts.adult, "ANSWER BRIEFLY", TEAL_EXPRESSION_PROMPT, texts.roleplayForm("first", "Ilse"), texts.roleplayBehaviour, texts.roleplayAdult, "YOU ARE ILSE", "I KEEP HENS");
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(text).toContain(`${texts.roleplayAdult}\n\nYOU ARE ILSE`);
  });

  it("know no clock in roleplay, unless told to", () => {
    expect(composeInstructions(persona({ roleplay: true }), general)).not.toContain("<sent>");
    expect(composeInstructions(persona({ roleplay: true, timeAwareness: true }), general)).toContain("<sent>");
    expect(composeInstructions(persona({ timeAwareness: false }), general)).not.toContain("<sent>");
  });

  it("take the persona's own About me in place of the general one", () => {
    const text = composeInstructions(persona({ aboutMe: "I AM A SAILOR" }), general);
    expect(text).toContain("I AM A SAILOR");
    expect(text).not.toContain("I KEEP HENS");
  });

  it("name the character in the third person, and have a character even without instructions", () => {
    expect(composeInstructions(persona({ roleplay: true, narration: "third" }), general)).toContain("*Ilse sits down");
    expect(composeInstructions(persona({ instructions: " " }), { instructions: "", aboutMe: "" })).toContain("You are a friendly assistant.");
  });

  it("end with the adults-only rule, whatever is chosen", () => {
    const flags = ["tonality", "adult", "roleplay", "timeAwareness", "memory", "greeting"] as const;
    for (let bits = 0; bits < 2 ** flags.length; bits++) {
      const change = Object.fromEntries(flags.map((f, i) => [f, Boolean(bits & (1 << i))]));
      expect(composeInstructions(persona(change), general).endsWith(texts.adultsOnly)).toBe(true);
    }
  });
});

// Taken over from Chatsundere word for word (its commit of 2026-12-23). A changed text is a changed character: if one
// changes on purpose, change its hash here too.
it("are Chatsundere's texts", () => {
  const hash = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 12);
  expect({
    tonality: hash(texts.tonality),
    adult: hash(texts.adult),
    behaviour: hash(texts.roleplayBehaviour),
    roleplayAdult: hash(texts.roleplayAdult),
    first: hash(texts.roleplayForm("first", "Ilse")),
    third: hash(texts.roleplayForm("third", "Ilse")),
    time: hash(texts.timeStamps),
    teal: hash(TEAL_EXPRESSION_PROMPT),
  }).toEqual({ tonality: "1b20cbf4da69", adult: "c26a60941449", behaviour: "0f7e81a3fd59", roleplayAdult: "d2fb2a2d8ef8", first: "50f877bd1248", third: "fc54e717e60b", time: "77b320c77708", teal: "a95e98ab19d6" });
});
