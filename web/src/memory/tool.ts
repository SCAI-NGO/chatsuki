// SPDX-License-Identifier: AGPL-3.0-or-later
import { no, type Toolbox } from "../tools/toolbox";
import { type Fact, unknownOf } from "./texts";

/** Told to a persona that remembers. Chatsundere's words, like the tool's own. */
export const aboutRemembering =
  "You keep a long-term memory of the user. When they share a lasting fact, preference, or correction worth remembering, you may call write_memory_entry to save it. Do not save momentary states or one-off requests.";

/** Lets a persona keep something at once, for example because the user asked it to. */
export const memoryTool = (known: () => { text: string; facts: readonly Fact[] }, keep: (fact: Fact) => Promise<void>): Toolbox => ({
  about: aboutRemembering,
  wanted: false,
  tools: [
    {
      name: "write_memory_entry",
      description:
        "Save a durable fact, preference, or correction about the user to your long-term memory, so you still know it in future conversations. Use it when the user shares something lasting and worth remembering — not for momentary states or one-off requests.",
      input: {
        type: "object",
        properties: {
          content: { type: "string", description: "The fact or preference to remember, as a short self-contained statement." },
          correction: { type: "boolean", description: "True if this corrects or replaces something already known about the user." },
        },
        required: ["content"],
      },
    },
  ],
  async use(_, input) {
    const text = (input.content ?? "").trim();
    if (!text) return no("Nothing to remember.");
    const { text: before, facts } = known();
    const fact = { text, correction: input.correction === "true" };
    if (unknownOf([fact], before, facts).length === 0) return { result: "Already remembered.", ok: true, note: null };
    await keep(fact);
    return { result: "Saved to memory.", ok: true, note: null };
  },
});
