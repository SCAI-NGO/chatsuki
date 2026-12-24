// SPDX-License-Identifier: AGPL-3.0-or-later

/** Something an expert looked up for its answer. */
export interface Looked {
  tool: string;
  what: string;
  ok: boolean;
}

/** One thing a persona did with a tool while it answered. */
export interface Step {
  /** Our own, not the model's: some servers want exactly nine letters and digits, and models repeat theirs. */
  id: string;
  tool: string;
  input: Record<string, string>;
  /** The whole input as JSON, where not all of it is text. */
  args?: string;
  /** What it is called for people, where the tool isn't one of ours; or whom it asked. */
  by?: string;
  /** What the expert it asked looked up. */
  looked?: Looked[];
  /** What the model was told. */
  result: string;
  ok: boolean;
  /** The note it was about. */
  note: string | null;
  /** How much of the answer was written before it, in letters. */
  at: number;
}

const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export const stepId = (): string => [...crypto.getRandomValues(new Uint8Array(9))].map((n) => letters[n % letters.length]).join("");

export const isSteps = (v: unknown): v is Step[] =>
  Array.isArray(v) &&
  v.every(
    (s: Partial<Step> | null) =>
      typeof s?.id === "string" &&
      typeof s.tool === "string" &&
      typeof s.input === "object" &&
      s.input !== null &&
      Object.values(s.input).every((i) => typeof i === "string") &&
      (s.args === undefined || typeof s.args === "string") &&
      (s.by === undefined || typeof s.by === "string") &&
      (s.looked === undefined || (Array.isArray(s.looked) && s.looked.every((l: Partial<Looked> | null) => typeof l?.tool === "string" && typeof l.what === "string" && typeof l.ok === "boolean"))) &&
      typeof s.result === "string" &&
      typeof s.ok === "boolean" &&
      (s.note === null || typeof s.note === "string") &&
      typeof s.at === "number",
  );

/** What the model gave the tool, to show it its own call again. */
export function argsOf({ input, args }: Pick<Step, "input" | "args">): Record<string, unknown> {
  try {
    return args === undefined ? input : JSON.parse(args);
  } catch {
    return input;
  }
}

/** An answer's text in the pieces its steps cut it into, each with the steps that followed it. */
export function piecesOf(text: string, steps: readonly Step[]): { text: string; steps: Step[] }[] {
  const pieces: { text: string; steps: Step[] }[] = [];
  let from = 0;
  for (const step of steps) {
    const last = pieces.at(-1);
    if (last && step.at <= from) last.steps.push(step);
    else {
      pieces.push({ text: text.slice(from, step.at).trim(), steps: [step] });
      from = step.at;
    }
  }
  pieces.push({ text: text.slice(from).trim(), steps: [] });
  return pieces;
}
