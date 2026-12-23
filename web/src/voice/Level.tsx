// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef } from "react";

/** A dot that grows with what is heard. */
export function Level({ of, quiet }: { of: () => AnalyserNode | undefined; /** Nothing is heard now. */ quiet?: boolean }) {
  const dot = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (quiet) return;
    const samples = new Uint8Array(256);
    let size = 0;
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const analyser = of();
      let sum = 0;
      if (analyser) {
        analyser.getByteTimeDomainData(samples);
        for (const s of samples) sum += ((s - 128) / 128) ** 2;
      }
      const level = Math.min(1, Math.sqrt(sum / samples.length) * 4);
      size += (level - size) * (level > size ? 0.5 : 0.12);
      dot.current!.style.transform = `scale(${0.45 + size * 0.55})`;
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [of, quiet]);
  return (
    <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-full bg-tint">
      <span ref={dot} style={{ transform: "scale(0.45)" }} className={`size-7 rounded-full ${quiet ? "bg-ink3" : "bg-spot"}`} />
    </span>
  );
}
