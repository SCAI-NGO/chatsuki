// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Piece, WordStream } from "@chatsuki/voice";
import { startWorker } from "../workers";
import { Cutter, frameMs, type Hears, joined, rate, Resampler, type Sensitivity } from "./cutter";
import tapUrl from "./tap.worklet?worker&url";
import type { Frame, Heard } from "./vadWorker";

/** "denied": somebody said no. "missing": there is none. "unavailable": something else has it, or this browser can't. */
export type MicrophoneReason = "denied" | "missing" | "unavailable";
export class MicrophoneError extends Error {
  override name = "MicrophoneError";
  readonly reason: MicrophoneReason;

  constructor(reason: MicrophoneReason) {
    super(`No microphone: ${reason}`);
    this.reason = reason;
  }
}

export interface MicrophoneOptions extends Partial<Hears> {
  /** "speech" cuts by itself what is said; "hold" takes everything until it is closed. */
  mode: "speech" | "hold";
  onEnd: Hears["onEnd"];
  sensitivity: Sensitivity;
  /** The silence that ends what is said, in ms (cutter.ts, `pause`). */
  pauseMs: number;
  /** Every 96 ms: how likely that was speech, 0 to 1. Only in "speech". */
  onFrame?(speech: number, ms: number): void;
  /** Gives the words while somebody still speaks (services.ts, `wordStream`). It ends with the microphone. */
  words?: WordStream;
  /** All the words so far of what is being said. */
  onWords?(soFar: string): void;
  /** It was unplugged or taken away, or what listens for speech failed. It is closed then. */
  onLost(): void;
}

export interface Microphone {
  /** Level and spectrum of what it hears. */
  analyser: AnalyserNode;
  setPause(ms: number): void;
  setSensitivity(level: Sensitivity): void;
  /** Turns it off. What was being said still comes through `onEnd`, at once, unless it is thrown away. */
  close(throwAway?: boolean): void;
}

let ears: Worker | undefined;
let sessions = 0;

function reasonOf(e: unknown): MicrophoneReason {
  const name = (e as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  return name === "NotFoundError" || name === "OverconstrainedError" ? "missing" : "unavailable";
}

/** Turns the microphone on. Rejects with a MicrophoneError. `signal` gives up while the browser still asks. */
export async function openMicrophone(options: MicrophoneOptions, signal?: AbortSignal): Promise<Microphone> {
  // Without https a page has no microphone.
  if (!navigator.mediaDevices?.getUserMedia) throw new MicrophoneError("unavailable");
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    throw new MicrophoneError(reasonOf(e));
  }
  const context = new AudioContext();
  const shut = () => {
    for (const track of stream.getTracks()) track.stop();
    void context.close().catch(() => {});
  };
  try {
    await context.audioWorklet.addModule(tapUrl);
    await context.resume();
    signal?.throwIfAborted();
  } catch (e) {
    shut();
    if (signal?.aborted) throw e;
    throw new MicrophoneError("unavailable");
  }

  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 256;
  const tap = new AudioWorkletNode(context, "tap", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit" });
  source.connect(analyser);
  // Some browsers let only that work which leads to the loudspeaker. The tap's output is silence.
  source.connect(tap).connect(context.destination);

  const session = ++sessions;
  let piece: Piece | undefined;
  const sound = (samples: Float32Array) => {
    piece ??= options.words?.piece((soFar) => options.onWords?.(soFar));
    piece?.add(samples);
  };
  const said = (pcm: Float32Array<ArrayBuffer>) => {
    const words = piece?.end();
    piece = undefined;
    // Whoever doesn't want them needn't handle that none came.
    words?.catch(() => {});
    options.onEnd({ pcm, seconds: pcm.length / rate, ...(words && { words }) });
  };
  const cutter = new Cutter({ onStart: () => options.onStart?.(), onSound: sound, onEnd: ({ pcm }) => said(pcm), onMisfire: () => options.onMisfire?.(), onPause: (share) => options.onPause?.(share) }, options.sensitivity, options.pauseMs);
  const resampler = new Resampler(context.sampleRate);
  /** Everything in "hold"; else the frames whose answer is still to come. */
  const waiting: Float32Array[] = [];
  let open = true;

  const heard = ({ data }: MessageEvent<Heard>) => {
    if ("failed" in data) return lost();
    if (data.session !== session) return;
    cutter.feed(waiting.shift()!, data.speech);
    options.onFrame?.(data.speech, frameMs);
  };
  const end = () => {
    open = false;
    ears?.removeEventListener("message", heard);
    ears?.removeEventListener("error", lost);
    tap.port.onmessage = null;
    shut();
  };
  function lost() {
    if (!open) return;
    end();
    if (options.mode === "speech") {
      ears?.terminate();
      ears = undefined;
    }
    options.words?.close();
    options.onLost();
  }

  if (options.mode === "speech") {
    ears ??= startWorker("speech");
    ears.addEventListener("message", heard);
    ears.addEventListener("error", lost);
  }
  stream.getAudioTracks()[0]?.addEventListener("ended", lost);
  tap.port.onmessage = ({ data }: MessageEvent<Float32Array<ArrayBuffer>>) =>
    resampler.feed(data, (samples) => {
      waiting.push(samples);
      // Held for a moment by mistake, nothing of it goes anywhere.
      if (options.words && options.mode === "hold" && waiting.length >= 5) for (const s of piece ? [samples] : waiting) sound(s);
      if (options.mode === "speech") ears?.postMessage({ session, samples } satisfies Frame);
    });

  return {
    analyser,
    setPause: (ms) => void (cutter.pauseMs = ms),
    setSensitivity: (level) => void (cutter.sensitivity = level),
    close(throwAway = false) {
      if (!open) return;
      end();
      if (throwAway) cutter.drop();
      else if (options.mode === "speech") cutter.end();
      else {
        const rest = resampler.rest();
        if (piece) sound(rest);
        said(joined([...waiting, rest]));
      }
      options.words?.close();
    },
  };
}
