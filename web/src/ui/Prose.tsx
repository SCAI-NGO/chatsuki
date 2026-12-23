// SPDX-License-Identifier: AGPL-3.0-or-later
import { memo, type ReactNode, useMemo } from "react";
import Markdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { CodeBlock } from "./prose/CodeBlock";
import { Formula } from "./prose/Formula";
import { withPlainMaths } from "./prose/maths";

const outside = /^(https?|mailto):/i;
type Element = Parameters<Extract<NonNullable<Components["pre"]>, (props: never) => unknown>>[0]["node"];
const textOf = (node: { type: string; value?: string; children?: unknown[] } | undefined): string => (node?.type === "text" ? (node.value ?? "") : ((node?.children ?? []) as (typeof node)[]).map(textOf).join(""));
const classesOf = (node: Element): string[] => (Array.isArray(node?.properties.className) ? node.properties.className.map(String) : []);

/** What a fenced block, or a formula of its own lines, is drawn as. */
function Block({ node, children, whole }: { node: Element; children?: ReactNode; whole: boolean }) {
  const code = node?.children[0];
  if (code?.type !== "element") return <pre>{children}</pre>;
  const classes = classesOf(code);
  const text = textOf(code).replace(/\n$/, "");
  if (classes.includes("math-display")) return <Formula text={text} block />;
  const language = classes.find((c) => c.startsWith("language-"))?.slice("language-".length).toLowerCase() ?? "";
  // A whole LaTeX document is no formula, and stays code.
  const shown = <CodeBlock text={text} language={language} whole={whole} />;
  return (language === "latex" || language === "tex" || language === "math") && !text.includes("\\documentclass") ? <Formula text={text} block otherwise={shown} /> : shown;
}

const components = (whole: boolean): Components => ({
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
  pre: ({ node, children }) => (
    <Block node={node} whole={whole}>
      {children}
    </Block>
  ),
  code: ({ node, children }) => (classesOf(node).includes("math-inline") ? <Formula text={textOf(node)} block={false} /> : <code>{children}</code>),
});
const folding = components(false);
const wholeOnes = components(true);
const remarkPlugins: Options["remarkPlugins"] = [remarkGfm, [remarkMath, { singleDollarTextMath: false }]];

/**
 * Markdown to read. HTML in it is shown as the text it is. `plugins` change what comes out (teal/); the list must be the
 * same one each time, or everything is drawn anew.
 */
export default memo(function Prose({ text, whole = false, plugins }: { text: string; /** Long code isn't folded. */ whole?: boolean; plugins?: Options["rehypePlugins"] }) {
  const plain = useMemo(() => withPlainMaths(text), [text]);
  return (
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={plugins} components={whole ? wholeOnes : folding}>
      {plain}
    </Markdown>
  );
});
