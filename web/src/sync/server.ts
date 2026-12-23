// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Hestia that whoever runs this Chatsuki has set, or "": there is none. It stands in the server's policy as well,
 * so the app can reach no other. The container makes the file (deploy/50-hestia.sh).
 * Undefined: it couldn't be asked just now.
 */
export async function hestiaAddress(): Promise<string | undefined> {
  const answer = await fetch("/server.json", { cache: "no-cache" }).catch(() => undefined);
  if (!answer?.ok) return undefined;
  const said = (await answer.json().catch(() => ({}))) as { hestia?: unknown };
  return typeof said.hestia === "string" ? said.hestia : "";
}

/** A server's address as people say it. */
export const hostOf = (address: string): string => (URL.canParse(address) ? new URL(address).host : address);
