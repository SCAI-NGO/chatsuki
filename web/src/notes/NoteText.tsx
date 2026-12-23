// SPDX-License-Identifier: AGPL-3.0-or-later
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const outside = /^(https?|mailto):/i;
const components: Components = {
  // A link to another note is only its text for now; links between notes come later.
  a: ({ href, children }) =>
    href && outside.test(href) ? (
      <a href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // Never loaded: the other side would see who reads the note, and when. Whoever wants to see it opens it.
  img: ({ src, alt }) => {
    const name = alt || String(src ?? "");
    return typeof src === "string" && outside.test(src) ? (
      <a href={src} target="_blank" rel="noreferrer">
        {name}
      </a>
    ) : (
      <span>{name}</span>
    );
  },
};

// Properties at the top, as Obsidian and Kumbu² write them.
const properties = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A note to read. HTML in it is shown as the text it is. */
export default function NoteText({ text }: { text: string }) {
  const head = properties.exec(text);
  return (
    <div className="markdown font-reading">
      {head?.[1] && <pre className="text-ink3">{head[1]}</pre>}
      <Markdown remarkPlugins={[remarkGfm]} components={components}>
        {head ? text.slice(head[0].length) : text}
      </Markdown>
    </div>
  );
}
