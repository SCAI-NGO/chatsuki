// SPDX-License-Identifier: AGPL-3.0-or-later

const two = (n: number) => String(n).padStart(2, "0");
/** A day as files are named by it: 2026-12-23. */
export const isoDay = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
export const isoTime = (at: number): string => `${two(new Date(at).getHours())}:${two(new Date(at).getMinutes())}`;

/** Hands somebody a file under this name. */
export function download(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser has to have read it before the address goes.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
