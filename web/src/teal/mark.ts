// SPDX-License-Identifier: AGPL-3.0-or-later
import { maskCodeRegions, replaceShowers } from "@chatsuki/voice";
import { resolveTealInline, resolveTealWrap } from "./renderMap";

/**
 * TEAL in a text, before Markdown sees it:
 *
 *   - Known sounds and moods (`[laugh]`, `[sarcastic]`) become a marker for an emoji with its name, or other letters, or nothing.
 *   - Known wrapping tags (`<whisper>…</whisper>`) become markers of private-use characters, which Markdown leaves alone
 *     and `rehypeTeal` turns into styled spans. The tags themselves would be shown as text, as all HTML is.
 *   - An emoji shower (`[sfx:emoji-shower 🔥🦊]`) becomes its emojis; that they fall is shower/'s part.
 *   - What isn't in the vocabulary stays as it is written: `[1]` and `[sic]` are no tags.
 *
 * Code stays as it is.
 */
export const TEAL_MARK_START = "\uE000";
export const TEAL_MARK_END = "\uE001";

/** Separates an emoji marker's accessible label from its emoji (see {@link tealEmojiMarker}). */
export const TEAL_MARK_SEP = "\uE002";

/**
 * Sentinel-encoded labelled emoji: `START label SEP emoji END`. The rehype
 * plugin renders it as `<span role="img" aria-label="label">emoji</span>`, so a
 * screen reader announces the core word rather than the emoji's name.
 */
function tealEmojiMarker(label: string, value: string): string {
  return `${TEAL_MARK_START}${label}${TEAL_MARK_SEP}${value}${TEAL_MARK_END}`;
}

/** Bracket content we consider a tag candidate; `(?!\()` excludes Markdown links. */
const TAG_CANDIDATE = /\[([A-Za-z][A-Za-z\- ]{0,38})\](?!\()/g;
const WRAP_CANDIDATE = /<(\/?)([a-z-]+)>/g;

export function preprocessTeal(src: string): string {
  const { masked, restore } = maskCodeRegions(src);
  let out = replaceShowers(masked, (emojis) => emojis.join("")).replace(TAG_CANDIDATE, (m, content: string) => {
    const action = resolveTealInline(content);
    if (action === null) return m;
    if (action.kind === "emoji") return tealEmojiMarker(action.label, action.value);
    if (action.kind === "text") return action.value;
    return "";
  });
  out = out.replace(WRAP_CANDIDATE, (m, slash: string, name: string) => {
    const action = resolveTealWrap(name);
    if (action === null) return m;
    if (action.kind === "wrap") return `${TEAL_MARK_START}${slash}${name}${TEAL_MARK_END}`;
    return "";
  });
  return restore(out);
}

/** Of an answer that is still coming: without a tag that has only half arrived, which would flash up as text. */
export function withoutHalfTag(text: string): string {
  const { masked } = maskCodeRegions(text);
  const half = /(?:\[[A-Za-z\- ]{0,38}|\[sfx:[^[\]\n]{0,96}|<\/?[a-z-]{0,20})$/.exec(masked);
  return half ? text.slice(0, text.length - half[0].length) : text;
}
