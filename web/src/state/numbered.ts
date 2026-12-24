// SPDX-License-Identifier: AGPL-3.0-or-later
/** The name with the next free number behind it. */
export function numbered(name: string, taken: readonly string[]): string {
  const bare = name.replace(/ \(\d+\)$/, "");
  const all = new Set(taken.map((t) => t.toLowerCase()));
  for (let n = 2; ; n++) if (!all.has(`${bare} (${n})`.toLowerCase())) return `${bare} (${n})`;
}
