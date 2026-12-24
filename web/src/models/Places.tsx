// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useId } from "react";
import { type HomeService, loadServices, useWays } from "../net/ways";

/** The services at home that speak a language of this family, such as "llm". Looks again when somebody comes back from setting one up. */
export function useHomeServices(family: "llm" | "mcp"): readonly HomeService[] {
  useEffect(() => {
    void loadServices();
    const back = () => document.visibilityState === "visible" && void loadServices();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  return useWays((w) => w.services).filter((s) => s.speaks.some((c) => c.startsWith(`${family}::`)));
}
export const placeOf = ({ way }: HomeService): string => `${way.home}/${way.id}`;

/** Where a server is: one of a few places by name. */
export function Places({ label, places, value, change }: { label: string; places: readonly { id: string; name: string }[]; value: string; change: (id: string) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="pb-1.5 text-sm font-semibold text-ink3">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {places.map((p) => (
          <label key={p.id} className="flex min-h-11 cursor-pointer items-center rounded-xl px-3.5 text-[0.9375rem] text-ink2 ring-[1.5px] ring-line ring-inset hover:bg-soft has-checked:bg-soft has-checked:font-semibold has-checked:text-ink has-checked:ring-2 has-checked:ring-spot has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-spot">
            <input type="radio" name={name} className="sr-only" checked={value === p.id} onChange={() => change(p.id)} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
