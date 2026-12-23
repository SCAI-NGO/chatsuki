// SPDX-License-Identifier: AGPL-3.0-or-later
/** The moon (tsuki) in a speech bubble (chat). */
export const Logo = ({ size = 28 }: { size?: number }) => (
  <svg viewBox="0 0 28 28" width={size} height={size} aria-hidden="true" className="flex-none">
    <path d="M14 2a12 12 0 1 1-6.4 22.2L2.6 25.6l1.6-4.8A12 12 0 0 1 14 2z" fill="currentColor" />
    <path d="M17.6 7.2a7.2 7.2 0 1 0 3.6 11.2 6.4 6.4 0 0 1-3.6-11.2z" className="fill-bg" />
  </svg>
);
