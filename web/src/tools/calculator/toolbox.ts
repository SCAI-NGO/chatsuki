// SPDX-License-Identifier: AGPL-3.0-or-later
import { no, type Toolbox } from "../toolbox";
import { calculate } from "./calculate";

/** In every chat whose model uses tools; there is nothing to switch, as in Chatsundere. */
export const calculator: Toolbox = {
  about: "",
  wanted: false,
  tools: [
    {
      name: "calculate_js",
      description: "Runs JavaScript and returns its output. Prefer it for any arithmetic, counting or work on text rather than doing it in your head, even for simple sums: it avoids slips such as miscounting the letters in a word. It reaches no files and no network.",
      input: {
        type: "object",
        properties: { code: { type: "string", description: "The JavaScript to run. The value of its last expression is returned, and what it writes with console.log. A script that uses await gives its value with return." } },
        required: ["code"],
      },
    },
  ],
  async use(_, { code = "" }, { room, signal }) {
    if (!code.trim()) return no("Say which JavaScript to run.");
    const { output, ok } = await calculate(code, signal);
    return { result: output.slice(0, room), ok, note: null };
  },
};
