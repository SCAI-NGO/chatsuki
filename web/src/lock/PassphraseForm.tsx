// SPDX-License-Identifier: AGPL-3.0-or-later
import { Eye, EyeOff } from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, fieldLook, IconButton, Labelled } from "../ui/controls";

export const shortest = 8;

/** A passphrase as it is typed, hidden until somebody wants to see it. */
function Secret({ label, hint, error, value, change, complete, autoFocus }: { label: string; hint?: string; error?: string; value: string; change: (v: string) => void; complete: string; autoFocus?: boolean }) {
  const { t } = useTranslation();
  const [seen, setSeen] = useState(false);
  return (
    <Labelled label={label} hint={hint} error={error}>
      {(ids) => (
        <span className="relative block">
          <input
            {...ids}
            type={seen ? "text" : "password"}
            autoFocus={autoFocus}
            autoComplete={complete}
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            onChange={(e) => change(e.target.value)}
            className={`${fieldLook} h-11.5 pr-12`}
          />
          <IconButton label={seen ? t("lock.hideTyped") : t("lock.showTyped")} aria-pressed={seen} onClick={() => setSeen(!seen)} className="absolute top-px right-px">
            {seen ? <EyeOff size={18} /> : <Eye size={18} />}
          </IconButton>
        </span>
      )}
    </Labelled>
  );
}

/**
 * Asks for what is known (`known` is its label), for a new passphrase, or for both. `submit` says what is wrong with
 * what was known, or nothing.
 */
export function PassphraseForm({
  known,
  fresh,
  least = shortest,
  action,
  danger,
  second,
  submit,
  cancel,
  cancelLabel,
  children,
}: {
  known?: string;
  fresh?: boolean;
  /** The fewest characters a new one may have. */
  least?: number;
  action: string;
  danger?: boolean;
  /** Something else on the page is the first choice. */
  second?: boolean;
  submit: (typed: { known: string; fresh: string }) => Promise<string | undefined>;
  cancel?: () => void;
  cancelLabel?: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState({ known: "", fresh: "", again: "" });
  const [wrong, setWrong] = useState<{ known?: string; fresh?: string; again?: string; all?: string }>({});
  const [busy, setBusy] = useState(false);
  const set = (field: keyof typeof typed) => (value: string) => {
    setTyped({ ...typed, [field]: value });
    setWrong({});
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    // By characters as people count them, not by code units.
    if (fresh && [...typed.fresh].length < least) return setWrong({ fresh: t("lock.tooShort", { n: least }) });
    if (fresh && typed.fresh !== typed.again) return setWrong({ again: t("lock.differ") });
    setBusy(true);
    try {
      const said = await submit(typed);
      if (said) setWrong({ known: said });
    } catch (e) {
      console.warn(e);
      setWrong({ all: t("lock.failed") });
    }
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => void send(e)} className="grid gap-4">
      {known && <Secret autoFocus={!second} label={known} error={wrong.known} value={typed.known} change={set("known")} complete="current-password" />}
      {fresh && (
        <>
          <Secret autoFocus={!known} label={t("lock.fresh")} hint={t("lock.freshText", { n: least })} error={wrong.fresh} value={typed.fresh} change={set("fresh")} complete="new-password" />
          <Secret label={t("lock.again")} error={wrong.again} value={typed.again} change={set("again")} complete="new-password" />
        </>
      )}
      {children}
      {wrong.all && (
        <p role="alert" className="text-sm text-danger">
          {wrong.all}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" look={danger ? "danger" : second ? "quiet" : "main"} disabled={busy || (known !== undefined && !typed.known) || (fresh && !typed.fresh)}>
          {busy ? t("lock.busy") : action}
        </Button>
        {cancel && <Button onClick={cancel}>{cancelLabel ?? t("common.cancel")}</Button>}
      </div>
    </form>
  );
}
