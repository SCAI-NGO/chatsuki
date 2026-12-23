// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Effort, isSends, nearest, type Sends } from "./effort.ts";
import type { Trace } from "./chat.ts";

/** Found out, or not: unknown counts as no, but may be looked at again. */
export type Fact = "yes" | "no" | "unknown";

/** What is known about one model on one server, measured there. The chat asks nothing else. */
export interface Profile {
  /** Raised when a field changes its meaning; another number is no profile. */
  format: 1;
  /** Which fields make it think how long. Empty: it doesn't think. */
  sends: Sends;
  trace: Trace;
  /** Whether it reliably uses tools, thinking and not. */
  tools: { thinking: Fact; plain: Fact };
  /** Whether the words after a tool's result make sense. */
  results: Fact;
  /** Whether a chat in which tools were used goes on without them. */
  replays: Fact;
  pictures: Fact;
  /** In tokens. `room` is what Ollama has to be asked for, where it would give too little by itself. */
  context: { model: number | null; served: number | null; room: number | null };
  /** What the server lacks for this model to work as it could. */
  lacks: ("reasoning parser" | "tool parser")[];
  /** Changes when the model or its server does; then it is time to look again. */
  mark: string;
  checkedAt: number;
}

const facts = new Set(["yes", "no", "unknown"]);
const isFact = (v: unknown) => facts.has(v as string);
const isCount = (v: unknown) => v === null || (typeof v === "number" && v > 0);

/** Whether something kept or brought in from elsewhere is a profile. Only known fields can get from it into a request. */
export function isProfile(v: unknown): v is Profile {
  if (typeof v !== "object" || v === null) return false;
  const p = v as Partial<Profile>;
  return (
    p.format === 1 &&
    isSends(p.sends) &&
    ["field", "tags", "open", "none"].includes(p.trace as string) &&
    isFact(p.tools?.thinking) &&
    isFact(p.tools?.plain) &&
    isFact(p.results) &&
    isFact(p.replays) &&
    isFact(p.pictures) &&
    isCount(p.context?.model) &&
    isCount(p.context?.served) &&
    isCount(p.context?.room) &&
    Array.isArray(p.lacks) &&
    p.lacks.every((l) => l === "reasoning parser" || l === "tool parser") &&
    typeof p.mark === "string" &&
    typeof p.checkedAt === "number"
  );
}

/** How many tokens a chat with it may have. */
export const contextOf = ({ context }: Profile): number | null => context.room ?? context.served ?? context.model;

/** Whether a tool may be offered when it thinks this long. */
export function usesTools(p: Profile, effort: Effort | undefined): boolean {
  const thinks = effort !== undefined && effort !== "off";
  return p.results === "yes" && p.tools[thinks ? "thinking" : "plain"] === "yes";
}

/** The effort for a chat with tools: thinking, where a model uses them only then. */
export function effortFor(p: Profile, wanted: Effort, withTools: boolean): Effort | undefined {
  const effort = nearest(p.sends, wanted);
  return withTools && effort === "off" && !usesTools(p, "off") && usesTools(p, "default") ? "default" : effort;
}
