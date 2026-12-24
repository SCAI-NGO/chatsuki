// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askPasskey, canUsePasskeys, forgetPasskey, makePasskey, PasskeyError } from "./passkey";

const salt = Uint8Array.from({ length: 32 }, (_, i) => i);
const secret = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
const credential = (prf?: object) => ({ rawId: Uint8Array.of(1, 2, 3).buffer, response: { getTransports: () => ["internal"] }, getClientExtensionResults: () => (prf ? { prf } : {}) });
const credentials = { create: vi.fn(), get: vi.fn() };
const signal = vi.fn(async () => {});

beforeEach(() => {
  vi.stubGlobal("PublicKeyCredential", { signalUnknownCredential: signal });
  Object.defineProperty(navigator, "credentials", { value: credentials, configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  signal.mockImplementation(async () => {});
});
const troubleOf = (work: Promise<unknown>) => work.then(() => undefined, (e: unknown) => (e instanceof PasskeyError ? e.trouble : e));

describe("a passkey", () => {
  it("is made only where its owner is checked, with the salt and a name of its own", async () => {
    credentials.create.mockResolvedValue(credential({ enabled: true, results: { first: secret.buffer } }));
    const there = [{ id: Uint8Array.of(9), transports: ["usb"], addedAt: 1 }];
    const made = await makePasskey("Chatsuki, today", salt, there);
    expect(made).toEqual({ id: Uint8Array.of(1, 2, 3), secret, transports: ["internal"] });
    await makePasskey("Chatsuki, today", salt, there);
    const [one, two] = credentials.create.mock.calls.map(([o]) => o.publicKey);
    expect(one.authenticatorSelection).toEqual({ residentKey: "required", userVerification: "required" });
    expect(one.extensions).toEqual({ prf: { eval: { first: salt } } });
    expect(one.excludeCredentials).toEqual([{ type: "public-key", id: Uint8Array.of(9), transports: ["usb"] }]);
    expect(one.user.id).not.toEqual(two.user.id);
  });

  it("that gives its secret only later is taken, one that has none is refused and forgotten", async () => {
    credentials.create.mockResolvedValue(credential({ enabled: true }));
    expect((await makePasskey("x", salt, [])).secret).toBeUndefined();
    credentials.create.mockResolvedValue(credential());
    expect((await makePasskey("x", salt, [])).secret).toBeUndefined();
    expect(signal).not.toHaveBeenCalled();
    credentials.create.mockResolvedValue(credential({ enabled: false }));
    expect(await troubleOf(makePasskey("x", salt, []))).toBe("noKey");
    expect(signal).toHaveBeenCalledWith({ rpId: "localhost", credentialId: "AQID" });
  });

  it("is asked for any of those there are, with one salt", async () => {
    credentials.get.mockResolvedValue(credential({ results: { first: secret } }));
    expect(await askPasskey(salt, [{ id: Uint8Array.of(1), transports: [] }, { id: Uint8Array.of(2), transports: [] }])).toEqual({ id: Uint8Array.of(1, 2, 3), secret });
    const { publicKey } = credentials.get.mock.calls[0]![0];
    expect(publicKey).toMatchObject({ userVerification: "required", extensions: { prf: { eval: { first: salt } } } });
    expect(publicKey.allowCredentials).toHaveLength(2);
    for (const prf of [undefined, {}, { results: { first: secret.slice(0, 16) } }]) {
      credentials.get.mockResolvedValue(credential(prf));
      expect(await troubleOf(askPasskey(salt, []))).toBe("noKey");
    }
  });

  it("says why nothing came", async () => {
    credentials.get.mockRejectedValue(new DOMException("no", "NotAllowedError"));
    expect(await troubleOf(askPasskey(salt, []))).toBe("none");
    credentials.create.mockRejectedValue(new DOMException("there", "InvalidStateError"));
    expect(await troubleOf(makePasskey("x", salt, []))).toBe("known");
  });

  it("isn't offered where the browser says it can't, and is where it doesn't say", async () => {
    expect(await canUsePasskeys()).toBe(true);
    vi.stubGlobal("PublicKeyCredential", { getClientCapabilities: async () => ({ "extension:prf": false }) });
    expect(await canUsePasskeys()).toBe(false);
    forgetPasskey(salt);
    vi.stubGlobal("PublicKeyCredential", undefined);
    expect(await canUsePasskeys()).toBe(false);
  });
});
