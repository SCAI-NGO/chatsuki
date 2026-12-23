// SPDX-License-Identifier: AGPL-3.0-or-later
import { type Ending, endingOf, joined } from "./endings";

/** Whose turn it is. "waiting": a pause of the user's that may be the end; "trouble": a tap tries again. */
export type Phase = "off" | "listening" | "hearing" | "waiting" | "thinking" | "speaking" | "paused" | "trouble";
export type Trouble = "microphone" | "hearing" | "answer";
/** Sounds in place of a look: heard you, your turn, still thinking, something is wrong. */
export type Sign = "heard" | "yours" | "still" | "trouble";

/** What the turns need of the world. A reply that was withdrawn must not report back any more. `Piece` is what somebody said between two breaths, as the microphone gives it. */
export interface Ports<Piece> {
  /** Opens the microphone. It calls `started`, then `closed` or `misfired`; `lost` when it is gone. */
  open(): void;
  /** Closes it and forgets what it holds. */
  close(): void;
  /** Hands over at once what it holds and listens on. */
  flush(): void;
  transcribe(piece: Piece, signal: AbortSignal): Promise<string>;
  /** Sends the text and reads the reply aloud; `again`: in place of what was sent last. */
  say(text: string, again: boolean): void;
  /** The same reply once more, after it failed. */
  retry(): void;
  /** The reply falls silent where it is, or doesn't begin; `go` lets it go on. */
  hold(): void;
  go(): void;
  /** Ends the reading aloud; the reply is still written to its end. */
  quiet(): void;
  /** Ends the reply itself. */
  withdraw(): void;
  /** What the persona has been saying, to tell its echo from the user. */
  spoken(): string;
  sign(kind: Sign): void;
}

export interface Rules {
  pause: number;
  done: number;
  open: number;
  breath: number;
  barge: number;
}

export interface TurnState {
  phase: Phase;
  trouble: Trouble | null;
  /** The pause that runs: when it began and how long it is, by `performance.now()`. */
  pause: { from: number; ms: number } | null;
  /** The microphone hears the persona out of the loudspeaker, so talking over it is off until the mode is left. */
  echoes: boolean;
}

interface Said<Piece> {
  piece: Piece;
  /** Undefined until it is transcribed. */
  text?: string;
}

/** What people say to show they are listening, not to interrupt. */
const nods = /^(m+h*m*|h+m+|aha|ah|oh|ok|okay|yes|yeah|right|ja|genau|oui|sí|sì|si|sim|так|да|うん|はい|ええ|네|응|嗯|對|ndiyo)$/iu;
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const againAfter = 800;
const stillAfter = 3_500;
/** The sign is over before the microphone opens. */
const signTime = 280;

/**
 * Who speaks when, without anybody looking or pressing anything. Two things differ from live voice: how long a pause
 * may be depends on how the sentence sounds, and the microphone stays open while the reply is being thought out, so
 * that a turn that was taken too early simply goes on.
 */
export class Turns<Piece> {
  state: TurnState = { phase: "off", trouble: null, pause: null, echoes: false };
  private said: Said<Piece>[] = [];
  /** What the reply that is coming or spoken answers. */
  private sent: string | null = null;
  /** What goes out next replaces `sent`. */
  private again = false;
  /** Somebody talks into the reply; it isn't known yet whether they mean it. */
  private over: "thinking" | "speaking" | null = null;
  private sounded = false;
  private ended = false;
  private isOpen = false;
  /** No more patience: goes out as soon as it is transcribed. */
  private now = false;
  private quietSince = 0;
  private echoesHeard = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stop = new AbortController();

  constructor(
    private readonly ports: Ports<Piece>,
    /** Read each time, so that a change holds at once. */
    private readonly rules: () => Rules & { mayBarge: boolean },
    private readonly changed: () => void = () => {},
  ) {}

  start(): void {
    if (this.state.phase !== "off") return;
    this.reset();
    this.echoesHeard = 0;
    this.set("listening", { echoes: false });
    this.listen();
  }

  /** Leaves the mode. A reply on its way is still written into the chat. */
  leave(): void {
    if (this.state.phase === "off") return;
    this.shut();
    this.ports.quiet();
    this.reset();
    this.set("off");
  }

  // What the microphone says.

  started(): void {
    const { phase } = this.state;
    if (phase === "listening" || phase === "waiting") {
      this.set("hearing");
    } else if (phase === "thinking") {
      this.over = "thinking";
      this.ports.hold();
      this.set("hearing");
    } else if (phase === "speaking" && this.isOpen && this.rules().mayBarge) {
      this.later(() => {
        this.over = "speaking";
        this.ports.hold();
        this.set("hearing");
      }, this.rules().barge);
    }
  }

  misfired(): void {
    if (this.state.phase === "speaking") clearTimeout(this.timer);
    if (this.state.phase !== "hearing") return;
    if (this.said.length > 0) this.set("waiting");
    this.settle();
  }

  closed(piece: Piece): void {
    if (this.state.phase === "speaking") clearTimeout(this.timer);
    if (this.state.phase !== "hearing") return;
    const one: Said<Piece> = { piece };
    this.said.push(one);
    this.quietSince = performance.now() - this.rules().breath;
    this.set("waiting");
    this.patience();
    void this.write(one);
  }

  lost(): void {
    if (this.state.phase === "off") return;
    this.isOpen = false;
    if (this.sent !== null && !this.over) return;
    this.fail("microphone");
  }

  // What the reply does.

  sound(): void {
    this.sounded = true;
    if (this.state.phase !== "thinking") return;
    if (!this.rules().mayBarge || this.state.echoes) this.shut();
    this.set("speaking");
  }

  finished(): void {
    this.ended = true;
    if (this.state.phase === "thinking" || this.state.phase === "speaking") this.yours();
  }

  failed(): void {
    if (this.sent === null || this.state.phase === "off") return;
    this.over = null;
    this.fail("answer");
  }

  // What the user presses.

  /** One rule for a tap anywhere: the turn goes to the other one. */
  tap(): void {
    switch (this.state.phase) {
      case "hearing":
        if (this.over) {
          this.take();
          this.set("hearing");
          return;
        }
        this.now = true;
        this.ports.flush();
        return;
      case "waiting":
        if (this.over) this.take();
        this.now = true;
        this.patience();
        return;
      case "thinking":
      case "speaking":
        this.ports.withdraw();
        this.yours();
        return;
      case "paused":
        this.resume();
        return;
      case "trouble":
        this.repeat();
    }
  }

  pause(): void {
    const { phase } = this.state;
    if (phase === "off" || phase === "paused" || phase === "trouble") return;
    this.shut();
    if (this.sent !== null) this.ports.hold();
    this.set("paused");
  }

  resume(): void {
    if (this.state.phase !== "paused") return;
    if (this.over || this.sent !== null) {
      // What was said into the reply was cut off by the pause; the reply goes on.
      this.said = [];
      this.back();
    } else if (this.said.length > 0) {
      this.quietSince = performance.now();
      this.set("waiting");
      this.listen();
      this.patience();
    } else {
      this.set("listening");
      this.listen();
    }
  }

  private set(phase: Phase, more: Partial<TurnState> = {}): void {
    clearTimeout(this.timer);
    this.state = { ...this.state, trouble: null, pause: null, ...more, phase };
    if (phase === "thinking") this.stillThere();
    this.changed();
  }

  private later(run: () => void, ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(run, Math.max(0, ms));
  }

  private stillThere(): void {
    this.later(() => {
      this.ports.sign("still");
      this.stillThere();
    }, stillAfter);
  }

  private reset(): void {
    clearTimeout(this.timer);
    this.stop.abort();
    this.stop = new AbortController();
    this.said = [];
    this.sent = null;
    this.again = this.now = this.sounded = this.ended = false;
    this.over = null;
  }

  private listen(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.ports.open();
  }

  private shut(): void {
    if (this.isOpen) this.ports.close();
    this.isOpen = false;
  }

  private fail(trouble: Trouble): void {
    this.shut();
    this.ports.sign("trouble");
    this.set("trouble", { trouble });
  }

  private repeat(): void {
    const { trouble } = this.state;
    if (trouble === "answer") {
      this.sounded = this.ended = false;
      this.set("thinking");
      this.listen();
      this.ports.retry();
      return;
    }
    const open = this.said.filter((s) => s.text === undefined);
    this.quietSince = performance.now();
    this.set(this.said.length > 0 ? "waiting" : "listening");
    this.listen();
    if (this.said.length > 0) this.patience();
    for (const s of open) void this.write(s);
  }

  private async write(one: Said<Piece>): Promise<void> {
    const { signal } = this.stop;
    for (let attempt = 1; ; attempt++) {
      try {
        const text = await this.ports.transcribe(one.piece, signal);
        if (signal.aborted) return;
        one.text = text.trim();
        break;
      } catch {
        if (signal.aborted) return;
        // Nobody is interrupted by it: while they talk it keeps trying.
        if (attempt >= 2 && this.state.phase !== "hearing") {
          if (this.over) {
            // The reply matters more than a word nobody could make out.
            this.said = this.said.filter((s) => s !== one);
            if (this.state.phase === "waiting") this.settle();
          } else if (this.said.includes(one) && this.state.phase !== "paused") this.fail("hearing");
          return;
        }
        // A tunnel, more often than not.
        await new Promise((r) => setTimeout(r, againAfter));
        if (signal.aborted) return;
      }
    }
    if (!this.said.includes(one)) return;
    if (this.over) {
      if (this.meant(one.text)) this.take();
      else this.said = this.said.filter((s) => s !== one);
    }
    this.said = this.said.filter((s) => s.text !== "");
    // Whoever is talking again is left alone.
    if (this.state.phase === "waiting") this.settle();
  }

  /** Whether that was said to the persona: not a nod, and not the persona itself out of the loudspeaker. */
  private meant(text: string): boolean {
    const words = wordsOf(text);
    if (words.length === 0) return false;
    if (this.over === "thinking") return true;
    if (words.every((w) => nods.test(w))) return false;
    const theirs = new Set(wordsOf(this.ports.spoken()));
    if (words.filter((w) => theirs.has(w)).length / words.length < 0.75) return true;
    if (++this.echoesHeard >= 2) this.state = { ...this.state, echoes: true };
    return false;
  }

  /** The reply is over because somebody goes on talking. */
  private take(): void {
    this.ports.withdraw();
    // Nothing of it was heard yet: what is said now belongs to the same turn.
    if (this.over === "thinking" && this.sent !== null) {
      this.said.unshift({ piece: this.said[0]?.piece as Piece, text: this.sent });
      this.again = true;
    }
    this.over = null;
    this.sent = null;
    this.sounded = this.ended = false;
  }

  /** After a piece was understood, or was nothing. */
  private settle(): void {
    if (this.said.length > 0) this.patience();
    else if (this.over) this.back();
    else {
      this.now = false;
      this.set("listening");
    }
  }

  /** To the reply somebody seemed to interrupt. */
  private back(): void {
    this.over = null;
    if (this.ended) {
      this.yours();
      return;
    }
    const talks = this.sounded;
    this.set(talks ? "speaking" : "thinking");
    if (talks && (!this.rules().mayBarge || this.state.echoes)) this.shut();
    else this.listen();
    this.ports.go();
  }

  private patience(): void {
    const texts = this.said.map((s) => s.text);
    const waits = texts.includes(undefined);
    const { pause, done, open } = this.rules();
    const known: Ending = waits ? "unsure" : endingOf(texts.at(-1) ?? "");
    const ms = this.now ? 0 : pause * (known === "done" ? done : known === "open" ? open : 1);
    this.state = { ...this.state, pause: { from: this.quietSince, ms } };
    this.changed();
    // `write` comes back here once the text is there.
    if (waits && (this.now || performance.now() - this.quietSince >= ms)) return;
    this.later(() => {
      if (this.over) return;
      if (this.said.some((s) => s.text === undefined)) this.now = true;
      else this.send();
    }, this.quietSince + ms - performance.now());
  }

  private send(): void {
    const text = joined(this.said.map((s) => s.text!));
    const again = this.again;
    this.reset();
    this.sent = text;
    this.ports.sign("heard");
    this.set("thinking");
    this.listen();
    this.ports.say(text, again);
  }

  private yours(): void {
    this.reset();
    this.set("listening");
    this.ports.sign("yours");
    if (this.isOpen) return;
    this.later(() => this.listen(), signTime);
  }
}
