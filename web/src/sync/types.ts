// SPDX-License-Identifier: AGPL-3.0-or-later
import { bookmarkType } from "../chats/bookmark";
import { chatType, messageType } from "../chats/chat";
import { connectionType, knownType, usualType } from "../models/records";
import { meaningType } from "../meaning/records";
import { pictureType, sightType } from "../pictures/picture";
import { noteType, vaultType } from "../notes/note";
import { personaType, portraitType } from "../personas/persona";
import { generalType } from "../state/data";
import type { Kept, RecordType } from "../storage/records";
import { mcpServerType } from "../tools/mcp/records";
import { expertType } from "../tools/expert/records";
import { webKeyType, webSettingsType } from "../tools/web/records";
import { speechKeyType, voiceType } from "../voice/records";
import { recoveryType } from "./recovery";

/**
 * Everything that is synced, what is needed by others first: pictures before the messages that name them, and messages before the
 * chat that names the last of them. What the notes mean goes last, as a device can find it out itself. A new kind of
 * record comes in here; one that isn't here stays on its device.
 */
export const syncedTypes = [portraitType, vaultType, personaType, noteType, connectionType, knownType, usualType, speechKeyType, voiceType, webKeyType, webSettingsType, expertType, mcpServerType, pictureType, sightType, messageType, chatType, bookmarkType, generalType, recoveryType, meaningType] as unknown as readonly RecordType<Kept>[];
