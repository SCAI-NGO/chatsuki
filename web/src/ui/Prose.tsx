// SPDX-License-Identifier: AGPL-3.0-or-later
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";

const outside = /^(https?|mailto):/i;
const components: Components = {
  // In a note, a link to another one is only its text for now; links between notes come later.
  a: ({ href, children }) =>
    href && outside.test(href) ? (
      <a href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  // Never loaded: the other side would see who reads this, and when, and a model could be tricked into telling it things. Whoever wants to see it opens it.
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

/** Markdown to read. HTML in it is shown as the text it is. `plugins` change what comes out (teal/). */
export default function Prose({ text, plugins }: { text: string; plugins?: Options["rehypePlugins"] }) {
  return (
    <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={plugins} components={components}>
      {text}
    </Markdown>
  );
}
