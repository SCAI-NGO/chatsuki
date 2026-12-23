// SPDX-License-Identifier: AGPL-3.0-or-later

/** The moon's phase as a gauge: new is empty, full is full. In eight steps, lit from the right. */
export function Moon({ full, size = 16 }: { full: number; size?: number }) {
  const phase = Math.min(1, Math.max(0.12, Math.round(full * 8) / 8));
  const curve = Math.abs(1 - 2 * phase) * 8;
  return (
    <svg viewBox="-10 -10 20 20" width={size} height={size} aria-hidden="true" className="flex-none text-spot">
      <circle r="9" fill="none" stroke="currentColor" strokeWidth="1.4" opacity=".55" />
      <path d={`M0-8A8 8 0 0 1 0 8A${curve} 8 0 0 ${phase < 0.5 ? 0 : 1} 0-8`} fill="currentColor" />
    </svg>
  );
}
