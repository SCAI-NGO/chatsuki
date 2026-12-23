// SPDX-License-Identifier: AGPL-3.0-or-later
import { lazy, Suspense, useMemo } from "react";
import { preprocessTeal, withoutHalfTag } from "./mark";
import { displayPlainText } from "./plainText";
import { rehypeTeal } from "./rehypeTeal";

const Prose = lazy(() => import("../ui/Prose"));
const plugins = [rehypeTeal];

/** What a persona said: Markdown, with TEAL's sounds and moods as emojis and its ways of speaking as styles. */
export function Said({ text, coming = false, whole = false }: { text: string; coming?: boolean; /** Long code isn't folded. */ whole?: boolean }) {
  const here = coming ? withoutHalfTag(text) : text;
  const marked = useMemo(() => preprocessTeal(here), [here]);
  return (
    <Suspense fallback={<p className="whitespace-pre-wrap">{displayPlainText(here)}</p>}>
      <Prose text={marked} whole={whole} plugins={plugins} />
    </Suspense>
  );
}
