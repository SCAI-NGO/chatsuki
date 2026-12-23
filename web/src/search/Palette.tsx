// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { SearchList } from "./SearchList";

/** The search above whatever is open. The browser keeps the focus inside, and gives it back afterwards. */
export function Palette({ close }: { close: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const shown = dialog.current!;
    shown.showModal();
    return () => shown.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={t("nav.search")}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      // Only what is beside the box: everything in it lies in the box's one child.
      onClick={(e) => e.target === e.currentTarget && close()}
      className="mx-auto mt-[12dvh] max-h-[76dvh] w-[min(38rem,calc(100vw-1.5rem))] rounded-[18px] bg-raise text-ink shadow-2xl ring-1 ring-line backdrop:bg-black/45 open:flex"
    >
      <div className="flex min-h-0 w-full flex-col p-4 pb-2">
        <SearchList focus done={close} />
      </div>
    </dialog>
  );
}
