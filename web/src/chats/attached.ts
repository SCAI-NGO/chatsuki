// SPDX-License-Identifier: AGPL-3.0-or-later

/** A text given along with a message: a file from the device, or a note, as it was when it was sent. */
export interface Attached {
  name: string;
  text: string;
  /** Nobody gave it: the app did, because this phrase of the note came up. `cut`: there was no room for all of it. */
  trigger?: { note: string; phrase: string; cut?: boolean };
}

export const isAttached = (v: unknown): v is Attached[] => Array.isArray(v) &&
  v.every((f: Partial<Attached> | null) => typeof f?.name === "string" && typeof f.text === "string" && (f.trigger === undefined || (typeof f.trigger?.note === "string" && typeof f.trigger.phrase === "string")));

/** What the user gave along, without the notes that came by themselves. */
export const givenBy = (files: readonly Attached[]): Attached[] => files.filter((f) => !f.trigger);

/** What all files of a message may take, as they are kept: a message with its text has to fit into one record that can be synced. */
export const mostBytes = 600_000;
export const bytesOf = (files: readonly Attached[]): number => new TextEncoder().encode(JSON.stringify(files)).length;

/** A message as the model reads it: what was given along, each in a block no line of it can end, then the words. */
export function withFiles(words: string, files: readonly Attached[]): string {
  if (files.length === 0) return words;
  const blocks = files.map(({ name, text, trigger }) => {
    const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((m) => m[0].length));
    const fence = "`".repeat(longest + 1);
    const what = trigger ? `From the user's notes, added by the app because "${trigger.phrase}" came up${trigger.cut ? "; only its beginning" : ""}: ${name}` : `Attachment: ${name}`;
    return `${what}\n${fence}\n${text}\n${fence}`;
  });
  return [...blocks, words].filter(Boolean).join("\n\n");
}

export interface Refused {
  name: string;
  why: "kind" | "size";
}

/** Reads files that hold text, as far as there is room beside `before`. What a file holds decides, not what it is called. */
export async function readFiles(chosen: readonly File[], before: readonly Attached[]): Promise<{ files: Attached[]; refused: Refused[] }> {
  const files = [...before];
  const refused: Refused[] = [];
  for (const file of chosen) {
    const name = file.name.replace(/\s+/g, " ").trim() || "file.txt";
    try {
      // A picture is refused for what it is, whatever its size.
      const head = new Uint8Array(await file.slice(0, 4_096).arrayBuffer());
      if (head.includes(0) || /^(image|audio|video)\/(?!svg)/.test(file.type)) refused.push({ name, why: "kind" });
      else if (file.size > mostBytes) refused.push({ name, why: "size" });
      else {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
        if (bytesOf([...files, { name, text }]) > mostBytes) refused.push({ name, why: "size" });
        else files.push({ name, text });
      }
    } catch {
      refused.push({ name, why: "kind" });
    }
  }
  return { files, refused };
}
