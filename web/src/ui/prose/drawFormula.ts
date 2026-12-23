// SPDX-License-Identifier: AGPL-3.0-or-later
import katex from "katex";
import "katex/dist/katex.min.css";

interface Drawn {
  attributes?: Record<string, string>;
  children?: Drawn[];
  toNode(): Node;
}
// KaTeX leaves this open for others, but not in its types.
const toTree = (katex as unknown as { __renderToDomTree(text: string, options: object): Drawn }).__renderToDomTree;

/** The formula as elements; undefined where it is none, or isn't whole yet. */
export function drawFormula(text: string, block: boolean): HTMLElement | undefined {
  try {
    const tree = toTree(text, { displayMode: block, throwOnError: true, strict: "ignore", trust: false, maxSize: 20, maxExpand: 500 });
    // The server's policy refuses style attributes, but not styles that a script sets one by one.
    const renamed = (at: Drawn) => {
      if (at.attributes?.style) {
        at.attributes["data-style"] = at.attributes.style;
        delete at.attributes.style;
      }
      at.children?.forEach(renamed);
    };
    renamed(tree);
    const formula = tree.toNode() as HTMLElement;
    for (const e of formula.querySelectorAll<HTMLElement | SVGElement>("[data-style]")) {
      e.style.cssText = e.getAttribute("data-style")!;
      e.removeAttribute("data-style");
    }
    return formula;
  } catch {
    return undefined;
  }
}
