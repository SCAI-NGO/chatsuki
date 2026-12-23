// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect } from "react";
import { dropDictation, useDictation } from "./dictation";
import { endLive, useLive } from "./live";
import { stopSpeaking, useSpeaking } from "./speaking";

let here: string | null = null;

/** Every page of a chat that speaks or listens calls this: when somebody leaves the chat, it is silent and the microphone off. */
export function useVoiceHere(chat: string): void {
  useEffect(() => {
    here = chat;
    return () => {
      here = null;
      // Another page of the same chat may be on its way: with its first message a chat gets an address of its own.
      setTimeout(() => {
        if (here === chat) return;
        if (useLive.getState().chat === chat) endLive();
        if (useSpeaking.getState().chat === chat) stopSpeaking();
        if (useDictation.getState().chat === chat) dropDictation();
      });
    };
  }, [chat]);
}
