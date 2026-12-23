// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ButtonHTMLAttributes, type ReactNode, type TextareaHTMLAttributes, useId, useLayoutEffect, useRef } from "react";

const looks = {
  main: "bg-ink text-bg disabled:bg-soft disabled:text-ink3",
  quiet: "ring-[1.5px] ring-inset ring-line hover:ring-ink3 disabled:text-ink3",
  danger: "text-danger ring-[1.5px] ring-inset ring-danger/50 hover:ring-danger",
};
export const buttonLook = (look: keyof typeof looks) => `inline-flex min-h-11 items-center justify-center gap-2 rounded-[11px] px-4 text-[0.9375rem] font-semibold ${looks[look]}`;

export function Button({ look = "quiet", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof looks }) {
  return <button type="button" className={`${buttonLook(look)} ${className}`} {...rest} />;
}

/** A round field for an icon alone; `label` is read out and shown under the pointer. */
export function IconButton({ label, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={`grid size-11 flex-none place-items-center rounded-[11px] text-ink2 hover:bg-soft hover:text-ink ${className}`} {...rest} />;
}

/** On or off, the whole row to press. What it means stands below its name, not behind a question mark. */
export function Switch({ label, hint, on, change, disabled }: { label: string; hint?: string; on: boolean; change: (on: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={id}
      aria-describedby={hint ? `${id}-hint` : undefined}
      disabled={disabled}
      onClick={() => change(!on)}
      className="-mx-2.5 flex min-h-14 w-[calc(100%+1.25rem)] items-center gap-4 rounded-xl px-2.5 py-2 text-left enabled:hover:bg-soft"
    >
      <span className="min-w-0 flex-1">
        <span id={id} className={`block leading-snug font-semibold ${disabled ? "text-ink3" : ""}`}>
          {label}
        </span>
        {hint && (
          <span id={`${id}-hint`} className="block text-sm leading-snug text-ink3">
            {hint}
          </span>
        )}
      </span>
      <span className="switch" />
    </button>
  );
}

interface Choice<T extends string> {
  value: T;
  label: string;
  className?: string;
}

/** One of a few, side by side. */
export function Segmented<T extends string>({ label, hideLabel, value, choices, change }: { label: string; /** Where what stands beside it says it already. */ hideLabel?: boolean; value: T; choices: readonly Choice<T>[]; change: (value: T) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLabel ? "sr-only" : "pb-1.5 text-sm font-semibold text-ink3"}>{label}</legend>
      <div className="flex rounded-xl bg-soft p-[3px]">
        {choices.map((c) => (
          <label
            key={c.value}
            className={`flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-[9px] px-1.5 text-center text-[0.9rem] leading-tight text-ink2 has-checked:bg-raise has-checked:font-semibold has-checked:text-ink has-checked:shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-spot ${c.className ?? ""}`}
          >
            <input type="radio" name={name} className="sr-only" checked={c.value === value} onChange={() => change(c.value)} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const fieldLook = "w-full rounded-xl bg-raise px-3.5 ring-[1.5px] ring-inset ring-line placeholder:text-ink3 hover:ring-ink3 focus:ring-2 focus:ring-spot focus:outline-none";

/** A name above what belongs to it, and below it what helps or what is wrong. */
export function Labelled({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (ids: { id: string; "aria-describedby": string | undefined; "aria-invalid": boolean }) => ReactNode }) {
  const id = useId();
  const below = error ?? hint;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="block pb-1.5 text-sm font-semibold text-ink3">
        {label}
      </label>
      {children({ id, "aria-describedby": below ? `${id}-below` : undefined, "aria-invalid": Boolean(error) })}
      {below && (
        <p id={`${id}-below`} role={error ? "alert" : undefined} className={`pt-1.5 text-sm leading-snug ${error ? "text-danger" : "text-ink3"}`}>
          {below}
        </p>
      )}
    </div>
  );
}

/**
 * A text that grows with what is in it, so that all of it can be read without scrolling inside a box. Without
 * autoComplete="off" the browser writes what is in it to its session files, unencrypted, to restore the tab.
 */
export function TextArea({ value, rows = 3, className = "", ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const area = ref.current!;
    // The page must not jump while the box is measured.
    const scroller = area.closest("[data-scroller]");
    const top = scroller?.scrollTop ?? 0;
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
    if (scroller) scroller.scrollTop = top;
  }, [value]);
  return <textarea autoComplete="off" ref={ref} rows={rows} value={value} className={`${fieldLook} block resize-none overflow-hidden py-2.5 font-reading leading-relaxed ${className}`} {...rest} />;
}
