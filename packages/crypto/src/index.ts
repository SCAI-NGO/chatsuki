// SPDX-License-Identifier: AGPL-3.0-or-later
export { type Backup, checkBackup, makeBackup, readBackup, writeBackup } from "./backup.ts";
export { type Bytes, SealError, toBase64Url } from "./bytes.ts";
export { newRecoveryKey, readRecoveryKey, type RecoveryKey, writeRecoveryKey } from "./recoveryKey.ts";
export { openRecord, recordId, type SealedRecord, sealRecord } from "./records.ts";
export { isKdfParams, type Kdf, type KdfParams, newDeviceKey, newVault, openPasskeySlot, openPassphraseBytes, openSlot, openSlotBytes, openWith, passkeySlot, passphraseSlot, recoverySlot, type Slot, type Vault, wrapKey } from "./vaultKey.ts";
export { decodeJson, encodeJson } from "./rows.ts";
