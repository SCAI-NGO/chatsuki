// SPDX-License-Identifier: AGPL-3.0-or-later
import { isoDay, isoTime } from "../ui/download";
import { type Message, plainText } from "./chat";
import { longDayAndYear } from "./time";

interface Words {
  title: string;
  persona: string;
  you: string;
  /** What is said of an answer that didn't end by itself. */
  ends: Record<Exclude<Message["end"], "done">, string>;
}

/** Quoted, as names may hold any sign; JSON is YAML. */
const quoted = (text: string) => JSON.stringify(text.replace(/\s+/g, " ").trim());

/** The chat as it is shown, to read elsewhere: without thoughts and steps, files and pictures by name only. */
export function asMarkdown(path: readonly Message[], { title, persona, you, ends }: Words, now = Date.now()): string {
  const began = path[0]?.createdAt ?? now;
  const parts = [["---", `title: ${quoted(title)}`, `persona: ${quoted(persona)}`, `started: ${isoDay(began)} ${isoTime(began)}`, `exported: ${isoDay(now)} ${isoTime(now)}`, "---"].join("\n"), `# ${title}`];
  let day = "";
  for (const m of path) {
    if (isoDay(m.createdAt) !== day) {
      day = isoDay(m.createdAt);
      parts.push(`## ${longDayAndYear(m.createdAt)}`);
    }
    parts.push(`**${m.by === "user" ? you : persona}** · ${isoTime(m.createdAt)}`, ...[...m.pictures, ...m.files].map((f) => `*[${f.name}]*`), ...(plainText(m) ? [plainText(m)] : []), ...(m.end === "done" ? [] : [`*[${ends[m.end]}]*`]));
  }
  return `${parts.join("\n\n")}\n`;
}

/** A name for the file, of letters and digits of any script. */
export const fileNameFor = (title: string, at: number): string =>
  `${[...title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")].slice(0, 60).join("").replace(/^-+|-+$/g, "") || "chat"}-${isoDay(at)}.md`;
