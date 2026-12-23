// SPDX-License-Identifier: AGPL-3.0-or-later
import { create } from "zustand";
import { isMemoryVault, type NoteVault } from "../notes/note";
import type { Persona } from "../personas/persona";
import type { Chat } from "../chats/chat";
import { useChats } from "./chats";
import { useData } from "./data";
import { useNotes } from "./notes";

const storageKey = "chatsuki.hidePrivate";
const stored = () => {
  try {
    return localStorage.getItem(storageKey) === "yes";
  } catch {
    return false;
  }
};

/** Whether adult personas and private vaults are out of sight on this device, for when others look on. */
export const useHidePrivate = create<boolean>(() => stored());

export function setHidePrivate(hide: boolean): void {
  try {
    if (hide) localStorage.setItem(storageKey, "yes");
    else localStorage.removeItem(storageKey);
  } catch {
    // It still applies for this visit.
  }
  useHidePrivate.setState(hide, true);
}

/** The personas that may be shown. Every place that names personas asks here. */
export function useShownPersonas(): Persona[] {
  const hide = useHidePrivate();
  const personas = useData((d) => d.personas);
  return hide ? personas.filter((p) => !p.adult) : personas;
}

/** The vaults that may be shown: no persona's memory, and no private ones while those are hidden. */
export function useShownVaults(): NoteVault[] {
  const hide = useHidePrivate();
  return useNotes((d) => d.vaults).filter((v) => !isMemoryVault(v) && !(hide && v.adult));
}

/** The chats that may be shown, the last used first: those with personas that may be. */
export function useShownChats(): { chat: Chat; persona: Persona }[] {
  const personas = new Map(useShownPersonas().map((p) => [p.id, p]));
  return useChats((d) => d.chats).flatMap((chat) => {
    const persona = personas.get(chat.persona);
    return persona ? [{ chat, persona }] : [];
  });
}
