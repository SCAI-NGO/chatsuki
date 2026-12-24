// SPDX-License-Identifier: AGPL-3.0-or-later
import { type CSSProperties, useEffect } from "react";
import { useChats } from "../state/chats";
import { useSpeaking } from "../voice/speaking";
import { showersIn } from "./find";
import { rain, useRain } from "./rain";

/** What falls over the screen. It takes no taps and says nothing: the emojis stand in the text as well. */
export function Shower() {
  const showers = useRain((r) => r.showers);
  return [...showers].map(([number, drops]) => (
    <div key={number} aria-hidden="true" className="shower pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {drops.map(({ emoji, style }, n) => (
        <span key={n} style={style as CSSProperties}>
          {emoji}
        </span>
      ))}
    </div>
  ));
}

/** Lets fall what an answer asks for while it comes. What was there before the chat was opened has had its time; what is read aloud falls when it is heard. */
export function useShowers(chat: string): void {
  useEffect(() => {
    let id: string | undefined;
    let seen = 0;
    const look = ({ coming, messages }: ReturnType<typeof useChats.getState>, opened = false) => {
      const now = coming.get(chat);
      if (now && now.id !== id) [id, seen] = [now.id, opened ? showersIn(now.text).length : 0];
      if (!id) return;
      // An answer's last words may be in the message only.
      const text = now?.text ?? messages.get(id)?.text ?? "";
      const all = text.includes("[") ? showersIn(text) : [];
      const { chat: where, message } = useSpeaking.getState();
      const heard = where === chat && (message === null || message === id);
      if (!heard) all.slice(seen).forEach(rain);
      seen = Math.max(seen, all.length);
      if (!now) id = undefined;
    };
    look(useChats.getState(), true);
    return useChats.subscribe((state) => look(state));
  }, [chat]);
}
