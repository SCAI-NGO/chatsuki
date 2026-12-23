// SPDX-License-Identifier: AGPL-3.0-or-later
import { initial, usePortrait, useSpot } from "./looks";
import type { Persona } from "./persona";

/** A persona's head beside its name. */
export function Face({ persona, size }: { persona: Persona; size: number }) {
  const url = usePortrait(persona);
  const spot = useSpot(persona);
  return (
    <span aria-hidden="true" style={{ ...spot, width: size, height: size, fontSize: size * 0.5 }} className="grid flex-none place-items-center overflow-hidden rounded-full bg-tint font-display font-bold text-spot">
      {url ? <img src={url} alt="" className="size-full object-cover object-[50%_18%]" /> : initial(persona.name)}
    </span>
  );
}

/** The persona's picture filling its frame: the portrait, or its initial on printed dots. */
export function Picture({ persona, alt }: { persona: Persona; alt: string }) {
  const url = usePortrait(persona);
  if (url) return <img src={url} alt={alt} className="size-full object-cover object-[50%_18%]" />;
  return (
    <span aria-hidden="true" className="relative grid size-full place-items-center overflow-hidden bg-tint text-spot">
      <span className="halftone absolute inset-0 opacity-35 [mask:linear-gradient(200deg,#000,transparent_75%)]" />
      <span className="relative pb-6 font-display text-[7.5rem] leading-none font-black">{initial(persona.name)}</span>
    </span>
  );
}
