// SPDX-License-Identifier: AGPL-3.0-or-later
import Prose from "../ui/Prose";

// Properties at the top, as Obsidian and Kumbu² write them.
const properties = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A note to read. */
export default function NoteText({ text }: { text: string }) {
  const head = properties.exec(text);
  return (
    <div className="markdown font-reading">
      {head?.[1] && <pre className="text-ink3">{head[1]}</pre>}
      <Prose text={head ? text.slice(head[0].length) : text} />
    </div>
  );
}
