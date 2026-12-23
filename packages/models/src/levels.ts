// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Effort, type Level, levels } from "./effort.ts";

/** What a server made of the same short chat, asked in different ways. Null: it refused. */
export interface Renders {
  /** Told to think, without a level. */
  on: string | null;
  off: string | null;
  /** With a word that is no level anywhere. */
  nonsense: string | null;
  named: Partial<Record<Level, string | null>>;
}

/** What the server itself says about a model's levels. */
export interface Named {
  levels: readonly Level[];
  /** The one it thinks at when none is named. */
  usual?: Level;
}

// Where several names mean the same, the one people know best; of those the lower.
const preferred: readonly Level[] = ["low", "medium", "high", "max", "minimal", "xhigh"];

/**
 * The efforts a model really has, from the prompts its template makes: the same prompt is the same effort. No request
 * to the model itself is needed. `named` decides where prompts can't.
 */
export function effortsFrom({ on, off, nonsense, named }: Renders, said?: Named): Effort[] {
  const made = levels.flatMap((l) => (typeof named[l] === "string" ? [{ level: l, prompt: named[l] }] : []));
  // Some templates only print the word they are given: with it blanked out, their prompts are all the same. That they
  // differ says nothing then, and the server's own list decides.
  const blank = ({ level, prompt }: { level: Level; prompt: string }) => prompt.replaceAll(new RegExp(`\\b${level}\\b`, "gi"), "…");
  const words = new Set(made.map((m) => m.prompt));
  const prints = words.size > 1 && new Set(made.map(blank)).size === 1;

  let found: Level[];
  if (prints) {
    const usual: readonly Level[] = said?.levels.length ? said.levels : ["low", "medium", "high"];
    found = made.map((m) => m.level).filter((l) => usual.includes(l));
  } else {
    const groups = new Map<string, Level[]>();
    for (const { level, prompt } of made) groups.set(prompt, [...(groups.get(prompt) ?? []), level]);
    found = [...groups].flatMap(([prompt, names]) => {
      const listed = names.filter((n) => said?.levels.includes(n));
      // What it does anyway, or for a word it doesn't know, is a level only if the server calls it one.
      if ((prompt === on || prompt === nonsense || prompt === off) && listed.length === 0) return [];
      if (said?.usual && names.includes(said.usual)) return [said.usual];
      return preferred.filter((p) => (listed.length ? listed : names).includes(p)).slice(0, 1);
    });
  }

  // No effort changes anything: it doesn't think, or can't be told how.
  const thinks = found.length > 0 || (on !== null && off !== null && on !== off);
  if (!thinks) return [];
  // An "off" that makes the prompt of another effort is one in name only.
  const real = off !== null && off !== on && !found.some((l) => named[l] === off);
  return [...(real ? (["off"] as const) : []), "default", ...levels.filter((l) => found.includes(l))];
}
