// SPDX-License-Identifier: AGPL-3.0-or-later
import { encodeQR } from "qr";
import { useMemo } from "react";

/** Black on white whatever the colour scheme, as cameras want it, with the quiet edge the standard asks for. */
export function QrCode({ text, label }: { text: string; label: string }) {
  const rows = useMemo(() => encodeQR(text, "raw", { border: 4 }), [text]);
  const path = rows.map((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${rows.length} ${rows.length}`} shapeRendering="crispEdges" className="w-full max-w-64 rounded-xl">
      <path className="fill-white" d={`M0 0h${rows.length}v${rows.length}h-${rows.length}z`} />
      <path className="fill-black" d={path} />
    </svg>
  );
}
