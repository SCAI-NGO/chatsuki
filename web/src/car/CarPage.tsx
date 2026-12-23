// SPDX-License-Identifier: AGPL-3.0-or-later
import { Pause, Play, SlidersHorizontal, X } from "lucide-react";
import { type CSSProperties, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import type { Chat } from "../chats/chat";
import type { Persona } from "../personas/persona";
import { choiceOf, openChat, useChats } from "../state/chats";
import { useModels } from "../state/models";
import { useShownPersonas } from "../state/privacy";
import { neon } from "../theme/colour";
import { asProperties, schemeFor } from "../theme/schemes";
import { spotOn, spots } from "../theme/spots";
import { Switch } from "../ui/controls";
import { useTitle } from "../ui/hooks";
import { useVoiceHere } from "../voice/here";
import { useCanListen, useCanSpeak, type VoiceGap } from "../voice/services";
import { holdScreen, letScreen } from "../voice/wakeLock";
import { Meter } from "./levels";
import { Orb } from "./orb";
import { pauses, setCar, useCarSettings } from "./settings";
import { type Talk, talkIn } from "./talk";
import { tuning } from "./tuning";
import type { TurnState } from "./turns";

/** Nobody has said a word for so long: the screen may go dark again. */
const forgotten = 10 * 60_000;

/** The mode is always dark: light needs a dark ground, and a white screen at night has no place in a car. */
const night = schemeFor("chatsuki-night", false);

/** The colours of the two who talk. The user has teal, or blue where the persona has teal. */
function lightsOf({ spot }: Persona) {
  const { vivid } = tuning.look;
  return {
    night: neon(night.colours.bg, 0).map((v) => Math.round(v * 0.45)) as unknown as ReturnType<typeof neon>,
    me: neon(spots[spot === "teal" ? "blue" : "teal"].dark, vivid),
    them: neon(spots[spot].dark, vivid),
    trouble: neon(night.colours.danger, vivid),
  };
}

function Stage({ talk, persona, foot }: { talk: Talk; persona: Persona; foot: RefObject<HTMLDivElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const colours = useMemo(() => lightsOf(persona), [persona]);
  useEffect(() => {
    const c = canvas.current!;
    const g = c.getContext("2d");
    if (!g) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const orb = new Orb(() => tuning, () => still.matches);
    const [mine, theirs] = [new Meter(() => tuning.meter), new Meter(() => tuning.meter)];
    let last = performance.now();
    let phase = talk.turns.state.phase;
    let next = requestAnimationFrame(function draw(now) {
      next = requestAnimationFrame(draw);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { state } = talk.turns;
      if (state.phase !== phase) {
        if (state.phase === "thinking" || state.phase === "listening") orb.pulse();
        phase = state.phase;
      }
      const scale = Math.min(2, window.devicePixelRatio || 1);
      const [width, height] = [Math.round(c.clientWidth * scale), Math.round(c.clientHeight * scale)];
      if (c.width !== width || c.height !== height) Object.assign(c, { width, height });
      const source = talk.mine();
      mine.read(source, dt);
      theirs.read(state.phase === "speaking" ? talk.theirs() : null, dt);
      const top = 64 * scale;
      const room = Math.max(120 * scale, height - top - (foot.current?.offsetHeight ?? 0) * scale);
      const pause = state.pause && Math.min(1, (performance.now() - state.pause.from) / Math.max(1, state.pause.ms));
      orb.draw(g, { width, height, x: width / 2, y: top + room / 2, unit: Math.min(width * 0.94, room) / 2 }, dt, { phase, mine, theirs, open: source !== null, pause }, colours);
    });
    return () => cancelAnimationFrame(next);
  }, [talk, colours, foot]);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />;
}

function Settings({ name }: { name: string }) {
  const { t, i18n } = useTranslation();
  const { pause, mayBarge, signs } = useCarSettings();
  const seconds = new Intl.NumberFormat(i18n.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(pause / 1000);
  return (
    <section id="car-settings" aria-label={t("car.settings")} className="pointer-events-auto mx-auto grid w-full max-w-md gap-1 rounded-2xl bg-side px-4 py-3 text-left ring-[1.5px] ring-line ring-inset">
      <label className="grid grid-cols-[1fr_auto] items-center gap-x-3 py-1">
        <span className="leading-snug font-semibold">{t("car.pauseLength")}</span>
        <output className="text-ink2 tabular-nums">{t("car.seconds", { n: seconds })}</output>
        <input type="range" min={pauses.least} max={pauses.most} step={pauses.step} value={pause} aria-valuetext={t("car.seconds", { n: seconds })} onChange={(e) => setCar({ pause: Number(e.target.value) })} className="col-span-2 h-11 w-full accent-spot" />
        <span className="col-span-2 text-sm leading-snug text-ink3">{t("car.pauseHint")}</span>
      </label>
      <Switch label={t("car.barge", { name })} hint={t("car.bargeHint", { name })} on={mayBarge} change={(on) => setCar({ mayBarge: on })} />
      <Switch label={t("car.signs")} hint={t("car.signsHint")} on={signs} change={(on) => setCar({ signs: on })} />
    </section>
  );
}

function Drive({ chat, persona, back }: { chat: Chat; persona: Persona; back: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state: from } = useLocation();
  const [, redraw] = useState(0);
  const [setting, setSetting] = useState(false);
  const personaNow = useRef(persona);
  personaNow.current = persona;
  const [talk, setTalk] = useState<Talk>();
  const foot = useRef<HTMLDivElement>(null);
  useVoiceHere(chat.id);
  // Only a tap in Chatsuki brings this, and it counts once: after a reload the browser wants another before a sound.
  const [tapped] = useState((from as { tapped?: boolean } | null)?.tapped === true);
  useEffect(() => void navigate(".", { replace: true, state: null }), []);

  useEffect(() => {
    const made = talkIn(chat.id, () => personaNow.current, () => redraw((n) => n + 1));
    setTalk(made);
    if (tapped && navigator.userActivation?.isActive !== false) made.start();
    return () => made.leave();
  }, [chat.id, tapped]);

  const state: TurnState = talk?.turns.state ?? { phase: "off", trouble: null, pause: null, echoes: false };
  const { phase, trouble, echoes } = state;
  const on = phase !== "off" && phase !== "paused";
  useEffect(() => {
    if (!on) return;
    holdScreen("car");
    const enough = phase === "listening" ? setTimeout(() => letScreen("car"), forgotten) : undefined;
    return () => clearTimeout(enough);
  }, [on, phase]);
  useEffect(() => {
    if (on) return () => letScreen("car");
    return undefined;
  }, [on]);

  const name = persona.name || t("gallery.unnamed");
  const press = useCallback(() => {
    if (!talk) return;
    if (talk.turns.state.phase === "off") talk.start();
    else talk.turns.tap();
  }, [talk]);
  const leave = () => navigate(back, { replace: true });
  // For the one moment before the talk is there, nothing: it would be read out.
  const word = !talk ? "" : phase === "off" ? t("car.start") : trouble ? t(`car.trouble.${trouble}`) : t(`car.${phase as Exclude<typeof phase, "off" | "trouble">}`);
  const hint = !talk ? "" : phase === "off" ? t("car.startHint") : trouble ? t("car.again") : echoes && phase === "listening" ? t("car.echoes", { name }) : "";
  const pill = "pointer-events-auto inline-flex min-h-16 items-center justify-center gap-2.5 rounded-full bg-side/80 px-6 font-semibold ring-[1.5px] ring-line ring-inset hover:ring-ink3";

  return (
    <>
      {talk && <Stage talk={talk} persona={persona} foot={foot} />}
      <button type="button" aria-label={phase === "off" ? t("car.start") : t("car.tap")} onClick={press} className="absolute inset-0 size-full touch-manipulation focus-visible:-outline-offset-8" />
      <h1 className="pointer-events-none absolute inset-x-0 top-[max(1.25rem,env(safe-area-inset-top))] truncate px-6 text-center font-display text-xl font-black">{name}</h1>
      <div ref={foot} className="pointer-events-none absolute inset-x-0 bottom-0 grid gap-5 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
        <div>
          <p role="status" className="font-display text-[clamp(1.75rem,5.5vh,2.75rem)] leading-tight font-bold text-balance">
            {word}
          </p>
          <p className="mx-auto min-h-6 max-w-md text-balance text-ink2">{hint}</p>
        </div>
        {setting && <Settings name={name} />}
        <div className="flex justify-center gap-3">
          <button type="button" aria-label={t("car.settings")} title={t("car.settings")} aria-expanded={setting} onClick={() => setSetting(!setting)} className={`${pill} w-16 px-0!`}>
            <SlidersHorizontal size={22} />
          </button>
          <button type="button" disabled={phase === "off" || phase === "trouble"} onClick={() => (phase === "paused" ? talk?.turns.resume() : talk?.turns.pause())} className={`${pill} min-w-40 disabled:text-ink3`}>
            {phase === "paused" ? <Play size={22} /> : <Pause size={22} />}
            {phase === "paused" ? t("car.resume") : t("car.pause")}
          </button>
          <button type="button" aria-label={t("car.leave")} title={t("car.leave")} onClick={leave} className={`${pill} w-16 px-0!`}>
            <X size={24} />
          </button>
        </div>
      </div>
    </>
  );
}

/** Why the mode can't begin here; null: it can. */
function useReason(chat: Chat, persona: Persona): "noModel" | VoiceGap | null {
  const usual = useModels((m) => m.usual);
  const connections = useModels((m) => m.connections);
  const deaf = useCanListen();
  const mute = useCanSpeak(persona);
  return choiceOf(chat, persona, usual, connections).model ? (deaf ?? mute) : "noModel";
}

function Checked({ chat, persona }: { chat: Chat; persona: Persona }) {
  const { t } = useTranslation();
  const reason = useReason(chat, persona);
  const back = chat.tip === null ? `/chats/new/${persona.id}` : `/chats/${chat.id}`;
  const [loaded, setLoaded] = useState(false);
  useEffect(() => void openChat(chat.id).finally(() => setLoaded(true)), [chat.id]);
  if (!reason) return loaded && <Drive chat={chat} persona={persona} back={back} />;
  return (
    <div className="grid h-full place-content-center justify-items-center gap-4 px-6 text-center">
      <h1 className="font-display text-2xl font-black">{t("car.open")}</h1>
      <p className="max-w-md text-ink2">{reason === "noModel" ? t("car.needs") : t(`voice.why.${reason}`)}</p>
      {reason !== "noMicrophone" && (
        <Link to={reason === "noModel" ? "/settings/models" : "/settings/voice"} className="inline-flex min-h-11 items-center underline underline-offset-4">
          {t("nav.settings")}
        </Link>
      )}
      <Link to={back} className="inline-flex min-h-11 items-center text-ink2 underline underline-offset-4">
        {t("car.leave")}
      </Link>
    </div>
  );
}

/** Talking without hands or eyes: one screen, one place to tap, and signs to hear. */
export function CarPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  useTitle(t("car.open"));
  const chat = useChats((d) => d.chats.find((c) => c.id === id) ?? [...d.begun.values()].find((c) => c.id === id));
  const persona = useShownPersonas().find((p) => p.id === chat?.persona);
  if (!chat || !persona) return <Navigate to="/chats" replace />;
  return (
    <main style={{ ...asProperties(night.colours), ...({ "--spot": spotOn(persona.spot, night).spot } as CSSProperties), colorScheme: "dark" }} className="relative h-dvh overflow-hidden bg-bg text-ink select-none">
      <Checked chat={chat} persona={persona} />
    </main>
  );
}
