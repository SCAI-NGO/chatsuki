// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { Page } from "../ui/Page";
import { SearchList } from "./SearchList";

/** The search as a place of its own, as a phone has it. */
export function SearchPage() {
  const { t } = useTranslation();
  return (
    <Page title={t("nav.search")}>
      <div className="mx-auto grid max-w-[720px] px-4 pt-4 pb-10 md:px-6">
        <SearchList />
      </div>
    </Page>
  );
}
