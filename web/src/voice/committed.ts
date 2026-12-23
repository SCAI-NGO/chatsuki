// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * How much of a text that still comes won't change any more: up to the last paragraph that a blank line has closed. A
 * block of code that isn't closed yet stays out.
 */
export function committedLength(text: string): number {
  let inFence = false;
  let fenceMarker = "";
  let paraStart: number | null = null;
  let fenceStart: number | null = null;
  let committedEnd = 0;
  let lineStart = 0;
  for (let i = 0; i <= text.length; i++) {
    const atEnd = i === text.length;
    if (!atEnd && text[i] !== "\n") continue;
    const line = text.slice(lineStart, i);
    const trimmed = line.trim();
    const fenceOpen = /^(```|~~~)/.exec(trimmed);
    if (inFence) {
      if (fenceOpen && trimmed.startsWith(fenceMarker) && trimmed.slice(fenceMarker.length).trim() === "") {
        inFence = false;
        fenceStart = null;
      }
    } else if (fenceOpen) {
      inFence = true;
      fenceMarker = fenceOpen[1] ?? "```";
      if (paraStart === null) paraStart = lineStart;
      fenceStart = lineStart;
    } else if (trimmed === "" && !atEnd) {
      if (paraStart !== null) {
        // Include the blank line's newline in the committed prefix so that
        // tail text starts cleanly at the first non-blank character of the
        // next paragraph. `i` is the position of this `\n`; `i + 1` is the
        // start of the next line. Cap at text.length for the end-of-string case.
        committedEnd = Math.min(i + 1, text.length);
        paraStart = null;
      }
    } else if (paraStart === null) {
      paraStart = lineStart;
    }
    lineStart = i + 1;
  }
  // An unterminated fence withholds everything from its opening line onwards.
  if (inFence && fenceStart !== null) committedEnd = Math.min(committedEnd, fenceStart);
  return committedEnd;
}
