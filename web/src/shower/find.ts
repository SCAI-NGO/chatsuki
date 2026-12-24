// SPDX-License-Identifier: AGPL-3.0-or-later
import { maskCodeRegions, replaceShowers } from "@chatsuki/voice";

/** The emojis of every shower in a text, in order. One in code is code; one without emojis is none. */
export function showersIn(text: string): string[][] {
  const found: string[][] = [];
  replaceShowers(maskCodeRegions(text).masked, (emojis) => {
    if (emojis.length > 0) found.push(emojis);
    return "";
  });
  return found;
}
