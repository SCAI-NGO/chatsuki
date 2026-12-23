// SPDX-License-Identifier: AGPL-3.0-or-later
import { noteType, vaultType } from "../notes/note";
import { personaType, portraitType } from "../personas/persona";
import { generalType } from "../state/data";
import type { Kept, RecordType } from "../storage/records";
import { recoveryType } from "./recovery";

/**
 * Everything that is synced, what is needed by others first. A new kind of record comes in here; one that isn't here
 * stays on its device.
 */
export const syncedTypes = [portraitType, vaultType, personaType, noteType, generalType, recoveryType] as unknown as readonly RecordType<Kept>[];
