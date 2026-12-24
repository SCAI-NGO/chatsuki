// SPDX-License-Identifier: AGPL-3.0-or-later
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../ui/controls";
import { useAsking } from "./asking";

/** A tool that waits for the user's word, with everything that would go along. */
export function AskingCard({ chat, persona }: { chat: string; /** Its name. */ persona: string }) {
  const { t } = useTranslation();
  const id = useId();
  const asked = useAsking((a) => a.open.get(chat));
  if (!asked) return null;
  const { name, host, title, input, answer } = asked;
  return (
    <section role="alertdialog" aria-labelledby={`${id}-what`} aria-describedby={`${id}-where`} className="grid grid-cols-1 gap-3 rounded-2xl p-4 ring-[1.5px] ring-spot">
      <div className="leading-snug">
        <b id={`${id}-what`} className="[overflow-wrap:anywhere]">
          {t("mcp.ask.title", { name: persona, tool: title })}
        </b>
        <p id={`${id}-where`} className="text-sm text-ink2 [overflow-wrap:anywhere]">
          {t(Object.keys(input).length > 0 ? "mcp.ask.with" : "mcp.ask.without", { server: name, host })}
        </p>
      </div>
      {Object.keys(input).length > 0 && (
        <dl className="grid max-h-72 grid-cols-1 gap-2 overflow-auto rounded-xl bg-side px-3.5 py-2.5 text-sm">
          {Object.entries(input).map(([key, value]) => (
            <div key={key} className="min-w-0">
              <dt className="text-ink3 [overflow-wrap:anywhere]">{key}</dt>
              <dd className="font-mono text-[0.8125rem] whitespace-pre-wrap [overflow-wrap:anywhere]">{typeof value === "string" ? value : JSON.stringify(value, null, 1)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap gap-2">
        <Button look="main" onClick={() => answer("yes")}>
          {t("mcp.ask.yes")}
        </Button>
        <Button onClick={() => answer("chat")}>{t("mcp.ask.chat")}</Button>
        <Button onClick={() => answer("no")}>{t("mcp.ask.no")}</Button>
      </div>
    </section>
  );
}
