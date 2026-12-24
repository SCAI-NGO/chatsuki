// SPDX-License-Identifier: AGPL-3.0-or-later

/** How long a model thinks before it answers. "default" is thinking as the model does it by itself. */
export const efforts = ["off", "default", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof efforts)[number];
/** The levels a server knows by name, from the least to the most. */
export const levels = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Level = (typeof levels)[number];
export const isEffort = (v: unknown): v is Effort => efforts.includes(v as Effort);
export const isLevel = (v: unknown): v is Level => levels.includes(v as Level);

/** The fields of a request that say how to think. Nothing else can come into a request from a kept profile. */
export interface Send {
  think?: boolean | Level;
  reasoning_effort?: "none" | Level;
  chat_template_kwargs?: { enable_thinking: boolean };
  /** OpenRouter's own. */
  reasoning?: { enabled: boolean } | { effort: Level };
}

/** Which fields each effort takes. An effort that isn't here can't be asked for. */
export type Sends = Partial<Record<Effort, Send>>;

const known = new Set(["think", "reasoning_effort", "chat_template_kwargs", "reasoning"]);
const hasOnly = (v: unknown, key: string, good: (x: unknown) => boolean) => typeof v === "object" && v !== null && Object.keys(v).join() === key && good((v as Record<string, unknown>)[key]);
const isSend = (v: unknown): v is Send => {
  if (typeof v !== "object" || v === null || Array.isArray(v) || Object.keys(v).some((k) => !known.has(k))) return false;
  const { think, reasoning_effort: effort, chat_template_kwargs: kwargs, reasoning } = v as Record<string, unknown>;
  return (
    (think === undefined || typeof think === "boolean" || isLevel(think)) &&
    (effort === undefined || effort === "none" || isLevel(effort)) &&
    (kwargs === undefined || hasOnly(kwargs, "enable_thinking", (x) => typeof x === "boolean")) &&
    (reasoning === undefined || hasOnly(reasoning, "enabled", (x) => typeof x === "boolean") || hasOnly(reasoning, "effort", isLevel))
  );
};
export const isSends = (v: unknown): v is Sends => typeof v === "object" && v !== null && !Array.isArray(v) && Object.entries(v).every(([k, s]) => isEffort(k) && isSend(s));

/** The efforts a model has, in their order. */
export const effortsOf = (sends: Sends): Effort[] => efforts.filter((e) => sends[e]);

/**
 * What a model does when this effort is wanted: the same if it has it, else the next lower level, else its default.
 * Undefined: it doesn't think at all, or nobody has checked.
 */
export function nearest(sends: Sends, wanted: Effort): Effort | undefined {
  if (sends[wanted]) return wanted;
  const at = levels.indexOf(wanted as Level);
  for (let n = at - 1; n >= 0; n--) if (sends[levels[n]!]) return levels[n];
  return sends.default ? "default" : undefined;
}
