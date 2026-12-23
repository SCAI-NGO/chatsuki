// SPDX-License-Identifier: AGPL-3.0-or-later

// A fenced block to its end, or to the text's while it still comes; then code within a line.
const code = /(?<=^|\n)[ \t>]*(`{3,}|~{3,})[^\n]*(?:\n(?![ \t>]*\1[`~]*[ \t]*(?:\n|$))[^\n]*)*(?:\n[^\n]*)?|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\2(?!`)/g;
// \[…\] and $$…$$, \(…\), and $…$ as Pandoc reads it: no space inside, no letter or digit outside. "$5 and $6" is money.
const formula = /(?<!\\)\\\[([\s\S]+?)\\\]|(?<![\\$])\$\$(?!\$)([\s\S]+?)\$\$|(?<!\\)\\\(([^\n]+?)\\\)|(?<![\\$\w])\$(?![\s$])([^$\n]*?[^\s\\$])\$(?![\w$])/g;

/**
 * Writes the formulas of a text the one way the parser is told to read: `$$…$$` within a line, and a block of its own
 * between two lines of `$$`. Models write them in four ways. Code stays as it is.
 */
export function withPlainMaths(text: string): string {
  if (!/[$\\]/.test(text)) return text;
  const kept = [...text.matchAll(code)].map((m) => [m.index, m.index + m[0].length] as const);
  const inCode = (at: number) => kept.some(([from, to]) => at >= from && at < to);
  return text.replace(formula, (whole, bracket: string | undefined, dollars: string | undefined, round: string | undefined, dollar: string | undefined, at: number) => {
    if (inCode(at)) return whole;
    const within = round ?? dollar;
    if (within !== undefined) return `$$${within.trim()}$$`;
    const inner = (bracket ?? dollars)!;
    const before = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    const end = text.indexOf("\n", at + whole.length);
    const after = text.slice(at + whole.length, end < 0 ? undefined : end);
    const alone = !before.replace(/^[\s>]*(?:[-*+]|\d+[.)])?/, "").trim() && !after.trim();
    // In a table, a block would end the row.
    if (before.includes("|") || (dollars !== undefined && !alone && !inner.includes("\n"))) return `$$${inner.replace(/\s+/g, " ").trim()}$$`;
    const edge = /^[\s>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?/.exec(before)![0].replace(/[^\s>]/g, " ");
    const lines = inner.trim().split("\n").map((l) => edge + l.replace(/^[\s>]+/, ""));
    const start = before.trim() && !/^[\s>]*$/.test(before) ? `\n${edge}` : "";
    return `${start}$$\n${lines.join("\n")}\n${edge}$$${after.trim() ? `\n${edge}` : ""}`;
  });
}

const signs = [["$$", "$$"], ["\\[", "\\]"], ["\\(", "\\)"], ["$", "$"]] as const;
/** A formula without the signs around it, which many models write inside a ```latex block as well. */
export function bareFormula(text: string): string {
  const line = text.trim();
  const around = signs.find(([a, b]) => line.length > a.length + b.length && line.startsWith(a) && line.endsWith(b));
  return around ? line.slice(around[0].length, -around[1].length).trim() : line;
}
