// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { bareFormula } from "./maths";

type Draw = typeof import("./drawFormula").drawFormula;
let draw: Draw | undefined;

/** A formula, set by KaTeX, which is loaded with the first one. One it can't read stands there as it was written, or as `otherwise`. */
export function Formula({ text, block, otherwise }: { text: string; block: boolean; otherwise?: ReactNode }) {
  const [ready, setReady] = useState(draw !== undefined);
  const [failed, setFailed] = useState("");
  const place = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (ready) return;
    let here = true;
    void import("./drawFormula").then(
      (m) => {
        draw = m.drawFormula;
        if (here) setReady(true);
      },
      // Not to be had, without a connection perhaps: the text stays.
      () => {},
    );
    return () => {
      here = false;
    };
  }, []);
  const drawn = ready && failed !== text;
  useLayoutEffect(() => {
    if (!drawn || !draw) return;
    const formula = draw(bareFormula(text), block);
    if (formula) place.current!.replaceChildren(formula);
    else setFailed(text);
  }, [drawn, text, block]);
  if (drawn) return <span key="drawn" ref={place} className={block ? "block overflow-x-auto overflow-y-hidden py-1" : undefined} />;
  if (otherwise) return otherwise;
  return block ? (
    <pre key="text">
      <code>{text}</code>
    </pre>
  ) : (
    <code key="text">{text}</code>
  );
}
