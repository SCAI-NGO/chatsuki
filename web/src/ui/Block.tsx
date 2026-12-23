// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from "react";

/** A part of a settings page under its own heading. */
export const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h2 className="pb-1 font-semibold">{title}</h2>
    <div className="grid gap-3 text-ink2">{children}</div>
  </section>
);
