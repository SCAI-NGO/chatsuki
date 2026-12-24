// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, fieldLook, Labelled } from "../../ui/controls";
import { Logo } from "../../ui/Logo";

/** Where a person comes back to from a server's sign-in. It opens nothing of theirs. `taken`: the tab they left has the answer. */
export function SignedIn({ answer, taken }: { answer: string; taken: boolean }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center justify-items-center gap-3 px-6 text-center">
      <Logo size={48} />
      <h1 className="pt-3 font-display text-2xl font-black">{t(taken ? "mcp.back.taken" : "mcp.back.waiting")}</h1>
      <p className="text-ink2">{t(taken ? "mcp.back.takenText" : "mcp.back.waitingText")}</p>
      {!taken && (
        <div className="grid w-full gap-3 pt-2 text-left">
          <Labelled label={t("mcp.back.answer")}>{(ids) => <input {...ids} type="text" readOnly value={answer} onFocus={(e) => e.target.select()} className={`${fieldLook} h-11 font-mono text-sm`} />}</Labelled>
          <Button look="main" onClick={() => void navigator.clipboard.writeText(answer).then(() => setCopied(true), () => {})}>
            {t(copied ? "lock.copied" : "lock.copy")}
          </Button>
        </div>
      )}
    </main>
  );
}
