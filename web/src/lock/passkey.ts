// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Bytes, toBase64Url } from "@chatsuki/crypto";
import type { Passkey } from "../storage/database";
import type { PasskeyAnswer } from "../storage/sealed";

/**
 * Passkeys as a key: with the PRF extension a passkey gives 32 bytes that depend on it and a salt, the same each time,
 * and only after its owner was checked. Nobody has to prove anything to a server here, so challenges and signatures
 * have no use: a wrong passkey's bytes open nothing (ADR 0036).
 */

/** Why there is no answer. "none": nobody allowed it, it isn't here, or the time ran out; the browser doesn't tell. */
export type PasskeyTrouble = "none" | "noKey" | "known";
export class PasskeyError extends Error {
  constructor(readonly trouble: PasskeyTrouble) {
    super(`The passkey gave nothing: ${trouble}.`);
  }
}

/** Whether this browser may be able to. Some say so only when a passkey is made. */
export async function canUsePasskeys(): Promise<boolean> {
  if (typeof PublicKeyCredential === "undefined" || !navigator.credentials) return false;
  try {
    return (await PublicKeyCredential.getClientCapabilities?.())?.["extension:prf"] !== false;
  } catch {
    return true;
  }
}

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const named = ({ id, transports }: Pick<Passkey, "id" | "transports">): PublicKeyCredentialDescriptor => ({ type: "public-key", id, transports: transports as AuthenticatorTransport[] });
// `eval` with one salt for all, never `evalByCredential`: not every password manager can do that one.
const asking = (salt: Bytes): AuthenticationExtensionsClientInputs => ({ prf: { eval: { first: salt } } });

function secretOf(credential: PublicKeyCredential): Bytes | undefined {
  const first = credential.getClientExtensionResults().prf?.results?.first;
  if (!first) return undefined;
  const bytes = first instanceof ArrayBuffer ? new Uint8Array(first) : new Uint8Array(first.buffer, first.byteOffset, first.byteLength);
  return bytes.length === 32 ? new Uint8Array(bytes) : undefined;
}

async function answered(asked: Promise<Credential | null>): Promise<PublicKeyCredential> {
  try {
    const credential = await asked;
    if (credential) return credential as PublicKeyCredential;
  } catch (e) {
    if (e instanceof DOMException && e.name === "InvalidStateError") throw new PasskeyError("known");
    if (!(e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError"))) console.warn(e);
  }
  throw new PasskeyError("none");
}

/** Asks for one of these passkeys, whichever its owner takes. */
export async function askPasskey(salt: Bytes, passkeys: readonly Pick<Passkey, "id" | "transports">[]): Promise<PasskeyAnswer> {
  const credential = await answered(navigator.credentials.get({ publicKey: { challenge: random(32), allowCredentials: passkeys.map(named), userVerification: "required", extensions: asking(salt) } }));
  const secret = secretOf(credential);
  if (!secret) throw new PasskeyError("noKey");
  return { id: new Uint8Array(credential.rawId), secret };
}

/** A new passkey. Without `secret` it has to be asked once more: some give theirs only then. */
export async function makePasskey(name: string, salt: Bytes, there: readonly Passkey[]): Promise<Omit<PasskeyAnswer, "secret" | "transports"> & { secret: Bytes | undefined; transports: string[] }> {
  const credential = await answered(
    navigator.credentials.create({
      publicKey: {
        challenge: random(32),
        rp: { name: "Chatsuki" },
        // Another one each time: with the same, a password manager would put the new passkey in place of the one that
        // another device made.
        user: { id: random(16), name, displayName: name },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        // The check is what keeps out somebody who just has the device. Android has the extension only for passkeys that
        // are kept in the device's own list.
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
        excludeCredentials: there.map(named),
        extensions: asking(salt),
      },
    }),
  );
  const id = new Uint8Array(credential.rawId);
  const secret = secretOf(credential);
  if (!secret && credential.getClientExtensionResults().prf?.enabled === false) {
    forgetPasskey(id);
    throw new PasskeyError("noKey");
  }
  return { id, secret, transports: (credential.response as AuthenticatorAttestationResponse).getTransports?.() ?? [] };
}

/** Tells the password manager that a passkey opens nothing any more, where the browser can. */
export function forgetPasskey(id: Bytes): void {
  if (typeof PublicKeyCredential === "undefined") return;
  const signals = PublicKeyCredential as { signalUnknownCredential?: (about: { rpId: string; credentialId: string }) => Promise<void> };
  void signals.signalUnknownCredential?.({ rpId: window.location.hostname, credentialId: toBase64Url(id) }).catch(() => {});
}
