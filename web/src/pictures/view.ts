// SPDX-License-Identifier: AGPL-3.0-or-later
import { fenced } from "../chats/attached";
import type { Pictured } from "./picture";

/** A picture as a model gets it: itself, in Base64, or in the words of another model. */
export type View = { type: string; data: string } | { told: string };
export type Views = ReadonlyMap<string, View>;

/** The newest pictures of a chat, as many as go along at most, and how many are left out at once. */
export const mostSeen = 20;
const leftOutAtOnce = 10;
/** The pictures that go along. Many are left out at once, so that the beginning of the chat stays the same for a while. */
export const newest = <T>(pictures: readonly T[]): readonly T[] => pictures.slice(Math.max(0, Math.ceil((pictures.length - mostSeen) / leftOutAtOnce)) * leftOutAtOnce);

/** About what a picture takes of what a model can read: some count more, some less. */
export const tokensOfPicture = ({ width, height }: Pick<Pictured, "width" | "height">): number => Math.ceil(width / 28) * Math.ceil(height / 28);

/** A message's pictures for a model: what is said about them, and those it looks at itself. */
export function picturesFor(pictures: readonly Pictured[], views: Views): { words: string; sent: { type: string; data: string }[]; tokens: number } {
  const sent: { type: string; data: string }[] = [];
  let tokens = 0;
  const words: string[] = [];
  const names: string[] = [];
  for (const p of pictures) {
    const view = views.get(p.id);
    if (view && "data" in view) {
      sent.push({ type: view.type, data: view.data });
      tokens += tokensOfPicture(p);
      names.push(p.name);
    } else if (view) words.push(`Picture: ${p.name}. You can't see it here; another model looked at it for you and wrote:\n${fenced(view.told)}`);
    else words.push(`Picture: ${p.name}. You can't see it here. If it matters, say so, and never guess what it shows.`);
  }
  // Also so that a message with nothing but a picture isn't empty.
  if (names.length > 0) words.unshift(`${names.length > 1 ? "Pictures, in this order" : "Picture"}: ${names.join(", ")}`);
  return { words: words.join("\n\n"), sent, tokens };
}
