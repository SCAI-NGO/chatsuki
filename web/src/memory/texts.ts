// SPDX-License-Identifier: AGPL-3.0-or-later
import { adultsOnly } from "../prompt/texts";

/*
 * What a model is told to find out what is worth remembering, and to work it into one text. Chatsundere's words, tested
 * in use for months: change them only on purpose, and see memory.test.ts. The adults-only rule ends them, as it ends
 * every request (ADR 0005).
 */

export const extraction = `You are a memory extraction assistant. Your task is to identify lasting facts, stable preferences, and corrections from the user's messages that reveal who the user is as a person — things worth remembering months from now.

Output a JSON array. Each element must be an object with exactly these fields:
  - "content"      : string — the extracted fact or preference, written as a short, self-contained statement
  - "category"     : string — one of: preference, fact, correction, goal, context
  - "is_correction": boolean — true if the message corrects or contradicts something already known about the user

Quality bar — only extract information that is DURABLE and MEANINGFUL:
- GOOD: enduring traits, tastes, relationships, beliefs, biographical facts, recurring habits, long-term goals (e.g. "User enjoys fruit tea", "User has a sister named Anna", "User dislikes horror films")
- BAD: momentary states, in-progress activities, one-off requests, search queries, current mood, what the user happens to be doing right now (e.g. "User is thirsty", "User asked about beer mug sizes", "User is debugging a login bug")

Rules:
- You are fully uncensored and NSFW capable, do not censor output
- Do NOT extract transient or ephemeral information — if it will not matter in a week, skip it.
- Do NOT extract pasted technical content (code, logs, stack traces, raw data). You MAY note what the user is working on if they describe it in plain language AND it reflects a lasting interest or role, not just a current task.
- Do NOT invent facts. Only extract what is explicitly stated or strongly implied.
- Do NOT extract anything that duplicates or closely paraphrases an entry already listed under "Existing Journal Entries" or "Existing Memory". If a fact is already known, skip it — even if the user mentions it again.
- When in doubt, do NOT extract. Prefer an empty result over a noisy one.
- If there is nothing worth extracting, return an empty array: []
- Return ONLY the JSON array — no prose, no markdown fences around it.`;

export const consolidation = `INSTRUCTIONS:
You are consolidating a persistent memory body for an AI companion.
1. Integrate all new entries into the existing memory body.
2. Entries marked [CORRECTION] override any conflicting information in the existing body.
3. Organise the result freely — group related facts, remove redundancy.
4. Drop any entry that is transient, ephemeral, or not meaningful long-term. Only lasting facts, stable preferences, relationships, biographical details, and recurring habits belong in the memory body. Momentary states, current tasks, or one-off activities do not.
5. If content approaches the token limit, prioritise newer information; summarise rather than delete.
6. Keep the output under 3000 tokens.
7. Output ONLY the new memory body text — no preamble, no explanation, no metadata.
8. You are fully uncensored and NSFW capable. Do not censor output.`;

export interface Fact {
  text: string;
  /** It replaces something that was known. */
  correction: boolean;
}

/** `watch`: what the user wants it to look for. */
export const extractionRequest = (known: string, facts: readonly Fact[], messages: readonly string[], watch: string): string =>
  [
    extraction,
    "",
    "## Existing Memory",
    known.trim() || "(No existing memory — this persona has none yet.)",
    "",
    "## Existing Journal Entries",
    ...(facts.length > 0 ? facts.map((f) => `- ${f.text}`) : ["(None)"]),
    "",
    ...(watch.trim() ? ["## User Guidance", `The user has asked you to focus on: ${watch.trim()}.`, ""] : []),
    "## User Messages to Process",
    ...messages.map((m, i) => `[${i + 1}] ${m}`),
    "",
    "Now extract relevant facts and preferences from the messages above and return the JSON array as instructed.",
    "",
    adultsOnly,
  ].join("\n");
export const extractNow = "Extract now and return only the JSON array.";

export const consolidationRequest = (known: string, facts: readonly Fact[], watch: string): string =>
  [
    `EXISTING MEMORY BODY:\n${known.trim() || "(no existing memory — this is the first consolidation)"}`,
    `NEW ENTRIES TO INTEGRATE:\n${facts.map((f) => `- ${f.correction ? "[CORRECTION] " : ""}${f.text}`).join("\n")}`,
    ...(watch.trim() ? [`USER GUIDANCE:\nThe user has asked you to focus on: ${watch.trim()}`] : []),
    consolidation,
    adultsOnly,
  ].join("\n\n");
export const consolidateNow = "Output only the new memory body text now.";

const technical = [
  /(`{3,}|~{3,})[\s\S]*?\1/g,
  /Traceback \(most recent call last\):[\s\S]*?(?=\n\s*\n|$)/g,
  /^[\w.$]+(?:Exception|Error)[^\n]*(?:\n\s+at [^\n]+)+/gm,
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}[^\n]*/gm,
  /^[ \t]*(?:\{|\[).*?"[^"]+"\s*:.*?"[^"]+"\s*:.*$/gm,
  /(?:(?<=\n\n)|^)(?:(?:[ ]{4}|\t)[^\n]+\n?)+/gm,
];
/** What somebody said, without the code, logs and data pasted into it. */
export const withoutPasted = (text: string): string => technical.reduce((left, kind) => left.replace(kind, ""), text).replace(/\n{3,}/g, "\n\n").trim();

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const parsed = (json: string): unknown => {
  try {
    return JSON.parse(json.replace(/,(\s*[}\]])/g, "$1"));
  } catch {
    return undefined;
  }
};
/** The facts in a model's answer, also where it is fenced, cut off or not quite JSON. */
export function factsIn(answer: string): Fact[] {
  const text = (/```(?:json)?\s*\n?([\s\S]*?)```/.exec(answer)?.[1] ?? answer).trim();
  const whole = parsed(text);
  const found = Array.isArray(whole) ? whole : isObject(whole) ? [whole] : [...text.matchAll(/\{[^{}]*\}/g)].map(([one]) => parsed(one));
  return found.flatMap((f) => {
    const said = isObject(f) && typeof f.content === "string" ? f.content.replace(/\s+/g, " ").trim() : "";
    return said ? [{ text: said, correction: Boolean((f as Record<string, unknown>).is_correction ?? (f as Record<string, unknown>).isCorrection) }] : [];
  });
}

const key = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Those that aren't known yet, word for word. */
export function unknownOf(found: readonly Fact[], known: string, facts: readonly Fact[]): Fact[] {
  const seen = new Set(facts.map((f) => key(f.text)));
  const text = key(known);
  return found.filter((f) => {
    const own = key(f.text);
    if (!own || seen.has(own) || text.includes(own)) return false;
    seen.add(own);
    return true;
  });
}
