// SPDX-License-Identifier: AGPL-3.0-or-later

/** Whether what somebody said sounds finished: "open" asks for more patience, "unsure" for the usual. */
export type Ending = "done" | "open" | "unsure";

/**
 * Words nobody ends on, in all twelve languages at once: people don't always speak the language of the interface. Left
 * out is every word that can end a sentence in one of them ("Komm mit.", "What for?", "Ich weiß, dass sie da so war.").
 */
const openWords = new Set(
  `and or but because although if whether the my your um uh uhm er erm hmm
  und oder aber weil dass obwohl wenn ob sondern sowie bzw eine einen einem einer ähm äh öhm hm
  et ou mais parce que lorsque quand puisque avec dans pour euh heu
  y o pero porque aunque cuando con para eh este
  e ma perché anche quando con per ehm
  mas porque embora quando com para hum né
  і й та або але бо тому що щоб якщо коли е ем
  и или но защото че ако когато ъъ ъм
  na au lakini kwa sababu kama kwamba`.split(/\s+/),
);
/** Where words aren't parted by spaces: how an unfinished sentence ends. */
const openTails = /(えっと|えーと|あの|その|それで|けど|けれど|から|ので|のに|とか|って|そして|でも|[がをにはとで、]|그리고|그런데|하지만|그래서|는데|지만|니까|면서|고|음|어|然後|但是|可是|因為|所以|而且|如果|還有|或者|那個|就是|嗯|和|跟|的話)$/u;

export function endingOf(said: string): Ending {
  const text = said.trim();
  if (!text) return "unsure";
  if (/[?!？！]["'”’»」』)]*$/u.test(text)) return "done";
  // A pause that was written down, or a comma.
  if (/(\.\.+|[…,،、;:–—-])["'”’»」』)]*$/u.test(text)) return "open";
  // Speech services put a full stop behind everything, so the words count for more.
  const bare = text.replace(/[\p{P}\s]+$/u, "");
  const last = bare.split(/[\s\p{P}]+/u).at(-1)?.toLowerCase() ?? "";
  if (openWords.has(last) || openTails.test(bare)) return "open";
  return /[.。]["'”’»」』)]*$/u.test(text) ? "done" : "unsure";
}

/** The pieces between somebody's breaths as one text, without the full stops that the breaths left behind. */
export function joined(pieces: readonly string[]): string {
  const said = pieces.map((p) => p.trim()).filter(Boolean);
  return said
    .map((p, n) => (n < said.length - 1 && endingOf(p) === "open" ? p.replace(/(\.+|…|。)$/u, "").trimEnd() : p))
    .map((p, n) => (n > 0 ? p.replace(/^(\.\.+|…)\s*/u, "") : p))
    .join(" ");
}
