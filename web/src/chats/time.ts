// SPDX-License-Identifier: AGPL-3.0-or-later
import { formatLocale } from "../i18n/i18n";

const dayOf = (at: number) => new Date(at).toDateString();
/** The time today, the date before. */
export const shortTime = (at: number): string =>
  new Intl.DateTimeFormat(formatLocale(), dayOf(at) === dayOf(Date.now()) ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" }).format(at);
export const longDay = (at: number): string => new Intl.DateTimeFormat(formatLocale(), { weekday: "long", day: "numeric", month: "long" }).format(at);
export const sameDay = (a: number, b: number): boolean => dayOf(a) === dayOf(b);
export const longDayAndYear = (at: number): string => new Intl.DateTimeFormat(formatLocale(), { dateStyle: "full" }).format(at);
/** When exactly, for one message. */
export const dayAndTime = (at: number): string => new Intl.DateTimeFormat(formatLocale(), { dateStyle: "medium", timeStyle: "short" }).format(at);
