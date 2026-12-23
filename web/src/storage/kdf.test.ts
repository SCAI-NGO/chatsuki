// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
import { argon2Sync } from "node:crypto";
import { expect, it } from "vitest";
import { derive, inScript, inWebAssembly } from "./kdf";

it("gives the bytes of Argon2id (RFC 9106), whichever way it is computed", async () => {
  const params = { name: "argon2id", salt: Uint8Array.from({ length: 16 }, (_, i) => i), m: 1024, t: 3, p: 1 } as const;
  for (const passphrase of ["four grey herons", "café 茜 🦊"]) {
    const right = new Uint8Array(argon2Sync("argon2id", { message: passphrase, nonce: params.salt, parallelism: 1, tagLength: 32, memory: params.m, passes: params.t }));
    for (const way of [inWebAssembly, inScript, derive]) expect(await way(passphrase, params)).toEqual(right);
  }
});
