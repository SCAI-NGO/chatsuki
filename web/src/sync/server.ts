// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The Hestia that whoever runs this Chatsuki has set, or "": there is none. The container makes the
 * file (deploy/50-hestia.sh).
 * Undefined: it couldn't be asked just now, or something else answered, such as a sign-in page in front of it. The
 * app opens without a connection too, so it doesn't wait long for a server that says nothing.
 */
export async function hestiaAddress(patience = 4_000): Promise<string | undefined> {
  try {
    const answer = await fetch("/server.json", { cache: "no-cache", signal: AbortSignal.timeout(patience) });
    if (!answer.ok) return undefined;
    const said = (await answer.json()) as { hestia?: unknown } | null;
    return typeof said?.hestia === "string" ? said.hestia : "";
  } catch {
    return undefined;
  }
}

/** A server's address as people say it. */
export const hostOf = (address: string): string => (URL.canParse(address) ? new URL(address).host : address);
