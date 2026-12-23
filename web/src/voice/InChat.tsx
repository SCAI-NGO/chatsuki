// SPDX-License-Identifier: AGPL-3.0-or-later
import { AudioLines, Hand, Mic, Pause, Play, RotateCcw, SkipForward, Square, Volume2, X } from "lucide-react";
import { type PointerEvent, type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { create } from "zustand";
import type { Message } from "../chats/chat";
import type { Persona } from "../personas/persona";
import { stripTeal } from "@chatsuki/voice";
import { IconButton } from "../ui/controls";
import { dictate, dictationAnalyser, dropDictation, finishDictation, useDictation } from "./dictation";
import { Level } from "./Level";
import { endLive, holdLive, interruptLive, listenAnew, liveAnalyser, resumeLive, startLive, tryLiveAgain, useLive } from "./live";
import { outputAnalyser } from "./output";
import { useCanListen, useCanSpeak, useSpeech, type VoiceGap } from "./services";
import { pauseSpeaking, readAloud, resumeSpeaking, skipPiece, speakAlong, stopSpeaking, tryPieceAgain, useSpeaking } from "./speaking";
import { VoiceTrouble } from "./Trouble";

/** What somebody wanted that can't be done yet, and where. */
const useMissing = create<{ chat: string; gap: VoiceGap } | null>(() => null);
const explain = (chat: string, gap: VoiceGap) => useMissing.setState({ chat, gap }, true);
const understood = () => useMissing.setState(null, true);

const icon = { size: 17, strokeWidth: 1.75 };

/** Reads one message aloud. */
export function ReadButton({ message, persona }: { message: Message; persona: Persona }) {
  const { t } = useTranslation();
  const now = useSpeaking((s) => s.message === message.id);
  const live = useLive((l) => l.phase !== "off");
  const gap = useCanSpeak(persona);
  if (!stripTeal(message.text).trim()) return null;
  return (
    <IconButton
      label={now ? t("voice.stopReading") : t("voice.read")}
      disabled={live}
      className={`size-10! ${now ? "text-spot!" : "text-ink3!"} disabled:opacity-50`}
      onClick={() => {
        if (now) return stopSpeaking();
        if (gap) return explain(message.chat, gap);
        understood();
        dropDictation();
        void readAloud(message, persona);
      }}
    >
      {now ? <Square {...icon} fill="currentColor" size={14} /> : <Volume2 {...icon} />}
    </IconButton>
  );
}

const holdAfter = 300;

/** A tap turns the microphone on until the next one; held, it is on for as long as that. */
export function DictateButton({ chat }: { chat: string }) {
  const { t } = useTranslation();
  const phase = useDictation((d) => (d.chat === chat ? d.phase : "off"));
  const gap = useCanListen();
  const on = phase !== "off" && phase !== "writing";
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    held.current = false;
    if (e.button !== 0 || gap || phase !== "off") return;
    // The finger may slip off the button.
    e.currentTarget.setPointerCapture(e.pointerId);
    waiting.current = setTimeout(() => {
      held.current = true;
      understood();
      void dictate(chat, "hold");
    }, holdAfter);
  };
  const up = () => {
    clearTimeout(waiting.current);
    if (held.current) void finishDictation();
  };
  useEffect(() => () => clearTimeout(waiting.current), []);
  return (
    <IconButton
      label={on ? t("voice.dictateEnd") : t("voice.dictate")}
      aria-pressed={on}
      disabled={phase === "writing"}
      className={`touch-none rounded-full! select-none ${on ? "bg-spot! text-bg!" : ""} disabled:text-ink3!`}
      onPointerDown={down}
      onPointerUp={up}
      onPointerCancel={up}
      // A long touch would open the browser's menu.
      onContextMenu={(e) => e.preventDefault()}
      onClick={() => {
        if (held.current) return void (held.current = false);
        if (on) return void finishDictation();
        if (gap) return explain(chat, gap);
        understood();
        void dictate(chat, "speech");
      }}
    >
      <Mic size={20} strokeWidth={1.75} />
    </IconButton>
  );
}

/** Begins to talk with the persona. */
export function LiveButton({ chat, persona }: { chat: string; persona: Persona }) {
  const { t } = useTranslation();
  const [listen, speak] = [useCanListen(), useCanSpeak(persona)];
  return (
    <IconButton
      label={t("voice.live")}
      className="rounded-full! bg-ink text-bg!"
      onClick={() => {
        const gap = listen ?? speak;
        if (gap) return explain(chat, gap);
        understood();
        startLive(chat);
      }}
    >
      <AudioLines size={20} />
    </IconButton>
  );
}

/** Has every answer read aloud that comes while the chat is open, if that is wanted. */
export function useAloud(coming: string | undefined, chat: string, persona: Persona): void {
  const aloud = useSpeech((s) => s.settings.aloud);
  const can = useCanSpeak(persona) === null;
  useEffect(() => {
    if (coming && aloud && can && useLive.getState().phase === "off") void speakAlong(chat);
    // Only with a new answer, not when the setting changes in the middle of one.
  }, [coming]);
}

const Bar = ({ children, label }: { children: ReactNode; label: string }) => (
  <section aria-label={label} className="mx-auto w-full max-w-[768px] flex-none px-3 pt-2 md:px-6">
    <div className="flex min-h-14 items-center gap-1 rounded-2xl bg-side py-1.5 pr-1.5 pl-3">{children}</div>
  </section>
);
const Says = ({ children }: { children: ReactNode }) => (
  <p role="status" className="min-w-0 flex-1 pl-2 text-[0.9375rem] leading-snug text-ink2">
    {children}
  </p>
);

/** The words that came so far; of many the last. A screen reader gets them when they are all there. */
const Words = ({ children }: { children: string }) => (
  <span aria-hidden="true" className="flex max-h-[2lh] flex-col justify-end overflow-hidden text-ink [overflow-wrap:anywhere]">
    {children}
  </span>
);

function Failed({ children, close }: { children: ReactNode; close: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="min-w-0 flex-1 py-1.5">{children}</div>
      <IconButton label={t("voice.close")} className="self-start" onClick={close}>
        <X size={20} />
      </IconButton>
    </>
  );
}

function LiveBar({ persona }: { persona: Persona }) {
  const { t } = useTranslation();
  const { phase, held, failure, pause, words } = useLive();
  const speaking = useSpeaking();
  const name = persona.name || t("gallery.unnamed");
  const trouble = failure ?? speaking.failure;
  const again = failure ? tryLiveAgain : tryPieceAgain;
  const following = words && !held && (phase === "hearing" || phase === "transcribing");
  const theirs = phase === "thinking" || phase === "speaking";
  return (
    <Bar label={t("voice.live")}>
      {trouble ? (
        <div className="min-w-0 flex-1 py-1.5">
          <VoiceTrouble failure={trouble} />
        </div>
      ) : (
        <>
          <Level of={liveAnalyser} quiet={held || phase === "opening" || phase === "transcribing" || phase === "thinking"} />
          <Says>
            <span className={following ? "sr-only" : ""}>{held ? t("voice.lives.held") : phase !== "off" && phase !== "failed" && t(`voice.lives.${phase}`, { name })}</span>
            {following && <Words>{words}</Words>}
            {phase === "hearing" && (
              <span aria-hidden="true" className="mt-1 block h-1 max-w-40 overflow-hidden rounded-full bg-line">
                <span style={{ width: `${100 * (1 - pause)}%` }} className="block h-full rounded-full bg-spot" />
              </span>
            )}
          </Says>
        </>
      )}
      {trouble ? (
        <>
          <IconButton label={t("start.again")} onClick={again}>
            <RotateCcw size={20} strokeWidth={1.75} />
          </IconButton>
          <IconButton label={failure ? t("voice.listenAnew") : t("voice.skip")} onClick={failure ? listenAnew : skipPiece}>
            {failure ? <Mic size={20} strokeWidth={1.75} /> : <SkipForward size={20} strokeWidth={1.75} />}
          </IconButton>
        </>
      ) : (
        <>
          {theirs && !held && (
            <IconButton label={t("voice.interrupt")} onClick={interruptLive}>
              <Hand size={20} strokeWidth={1.75} />
            </IconButton>
          )}
          <IconButton label={held ? t("voice.goOn") : t("voice.hold")} onClick={held ? resumeLive : holdLive}>
            {held ? <Play size={20} strokeWidth={1.75} /> : <Pause size={20} strokeWidth={1.75} />}
          </IconButton>
        </>
      )}
      <IconButton label={t("voice.liveEnd")} className="text-danger!" onClick={endLive}>
        <X size={22} />
      </IconButton>
    </Bar>
  );
}

function ReadingBar() {
  const { t } = useTranslation();
  const { phase, failure, skipped } = useSpeaking();
  if (failure)
    return (
      <Bar label={t("voice.reading")}>
        <div className="min-w-0 flex-1 py-1.5">
          <VoiceTrouble failure={failure} />
        </div>
        <IconButton label={t("start.again")} onClick={tryPieceAgain}>
          <RotateCcw size={20} strokeWidth={1.75} />
        </IconButton>
        <IconButton label={t("voice.skip")} onClick={skipPiece}>
          <SkipForward size={20} strokeWidth={1.75} />
        </IconButton>
        <IconButton label={t("voice.stopReading")} onClick={stopSpeaking}>
          <X size={20} />
        </IconButton>
      </Bar>
    );
  return (
    <Bar label={t("voice.reading")}>
      <Level of={outputAnalyser} quiet={phase !== "playing"} />
      <Says>
        {t(phase === "paused" ? "voice.readingPaused" : phase === "waiting" ? "voice.readingWaits" : phase === "loading" ? "voice.readingLoads" : "voice.reading")}
        {skipped > 0 && <small className="block text-sm text-ink3">{t("voice.skipped", { n: skipped })}</small>}
      </Says>
      <IconButton label={phase === "paused" ? t("voice.goOn") : t("voice.pause")} onClick={phase === "paused" ? resumeSpeaking : pauseSpeaking}>
        {phase === "paused" ? <Play size={20} strokeWidth={1.75} /> : <Pause size={20} strokeWidth={1.75} />}
      </IconButton>
      <IconButton label={t("voice.stopReading")} onClick={stopSpeaking}>
        <Square size={16} fill="currentColor" />
      </IconButton>
    </Bar>
  );
}

function DictationBar() {
  const { t } = useTranslation();
  const { phase, hold, words, failure } = useDictation();
  if (failure)
    return (
      <Bar label={t("voice.dictate")}>
        <Failed close={dropDictation}>
          <VoiceTrouble failure={failure} />
        </Failed>
      </Bar>
    );
  return (
    <Bar label={t("voice.dictate")}>
      <Level of={dictationAnalyser} quiet={phase === "opening" || phase === "writing"} />
      <Says>
        <span className={words ? "sr-only" : ""}>{phase !== "off" && t(phase === "listening" && hold ? "voice.dictation.hold" : `voice.dictation.${phase}`)}</span>
        {words && <Words>{words}</Words>}
      </Says>
      <IconButton label={t("voice.discard")} onClick={dropDictation}>
        <X size={20} />
      </IconButton>
    </Bar>
  );
}

/** What is heard or said in this chat now, above the field to write in. */
export function VoiceBar({ chat, persona }: { chat: string; persona: Persona }) {
  const { t } = useTranslation();
  const live = useLive((l) => l.chat === chat);
  const reading = useSpeaking((s) => s.chat === chat);
  const dictation = useDictation((d) => d.chat === chat);
  const missing = useMissing((m) => (m?.chat === chat ? m.gap : null));
  if (live) return <LiveBar persona={persona} />;
  if (dictation) return <DictationBar />;
  if (reading) return <ReadingBar />;
  if (!missing) return null;
  return (
    <Bar label={t("voice.title")}>
      <Failed close={understood}>
        <p role="status" className="text-[0.9375rem] leading-snug text-ink2">
          {t(`voice.why.${missing}`)}{" "}
          {missing !== "noMicrophone" && (
            <Link to="/settings/voice" className="font-semibold text-ink underline underline-offset-4">
              {t("voice.toSettings")}
            </Link>
          )}
        </p>
      </Failed>
    </Bar>
  );
}
