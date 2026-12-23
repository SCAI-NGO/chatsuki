// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Segmented } from "../ui/controls";
import type { Grant } from "./note";

export interface AccessRow {
  id: string;
  picture?: ReactNode;
  name: string;
  about: string;
  access: Grant["access"] | undefined;
  /** What stands anyway, and can only be widened here. */
  least?: Grant["access"];
}

/** Who may do what, a row each; the same on a persona's page and on a vault's. */
export function AccessList({ rows, change }: { rows: readonly AccessRow[]; change: (id: string, access: Grant["access"] | null) => void }) {
  const { t } = useTranslation();
  return (
    <ul className="@container">
      {rows.map(({ id, picture, name, about, access, least }) => (
        <li key={id} className="grid gap-2 border-t border-line py-3 first:border-t-0 first:pt-0 @lg:grid-cols-[1fr_22rem] @lg:items-center">
          <span className="flex min-w-0 items-center gap-3">
            {picture}
            <span className="min-w-0 leading-snug">
              <b className="block truncate font-semibold">{name}</b>
              {about && <small className="line-clamp-2 text-sm text-ink3">{about}</small>}
            </span>
          </span>
          <Segmented
            label={t("access.of", { name })}
            hideLabel
            value={access ?? "none"}
            choices={(["none", "read", "write"] as const).filter((a) => !least || a !== "none").map((a) => ({ value: a, label: t(`access.${a}`) }))}
            change={(a) => change(id, a === "none" ? null : a)}
          />
        </li>
      ))}
    </ul>
  );
}
