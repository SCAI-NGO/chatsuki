// SPDX-License-Identifier: AGPL-3.0-or-later

// One way out for everything that is spoken. It holds no list of what comes next: speaking.ts does.
let context: AudioContext | undefined;
let analyser: AnalyserNode | undefined;
let playing: AudioBufferSourceNode | undefined;
let paused = false;
let rest: ReturnType<typeof setTimeout> | undefined;

/** A sound the browser can't read. */
export class UnreadableSound extends Error {
  override name = "UnreadableSound";
}

function open(): AudioContext {
  if (!context || context.state === "closed") {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(context.destination);
    // A new one runs by itself.
    if (paused) void context.suspend().catch(() => {});
  }
  return context;
}

/** Call it in the tap that starts something: browsers let a page make sound only after one. */
export function wakeOutput(): void {
  clearTimeout(rest);
  if (!paused) void open().resume().catch(() => {});
}

/** Level and spectrum of what is spoken; undefined until there was a sound. */
export const outputAnalyser = (): AnalyserNode | undefined => analyser;
/** Whether something is heard at this moment. */
export const isSounding = () => playing !== undefined && !paused;

/** Plays a sound to its end, or until `signal` ends it, which is silent at once. While paused it waits in its place. */
export async function play(sound: Blob, { highpass, signal }: { /** Leaves out what is below, in hertz. */ highpass?: number; signal?: AbortSignal } = {}): Promise<void> {
  const ctx = open();
  clearTimeout(rest);
  if (!paused && ctx.state !== "running") void ctx.resume().catch(() => {});
  const buffer = await ctx.decodeAudioData(await sound.arrayBuffer()).catch(() => {
    throw new UnreadableSound();
  });
  if (signal?.aborted) return;
  playing?.stop();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  let filter: BiquadFilterNode | undefined;
  if (highpass) {
    filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = highpass;
    filter.Q.value = Math.SQRT1_2;
    source.connect(filter).connect(analyser!);
  } else source.connect(analyser!);
  playing = source;
  await new Promise<void>((resolve) => {
    source.onended = () => resolve();
    // `ended` comes only while the context runs, so a stop during a pause has to say it itself.
    const stop = () => {
      source.stop();
      resolve();
    };
    signal?.addEventListener("abort", stop, { once: true });
    source.start();
  });
  source.disconnect();
  filter?.disconnect();
  if (playing !== source) return;
  playing = undefined;
  // An open way out takes power, and on a phone other apps' sound.
  rest = setTimeout(() => void ctx.suspend().catch(() => {}), 3000);
}

/** Holds the sound where it is. */
export async function pauseOutput(): Promise<void> {
  paused = true;
  // Also while it is only just starting.
  if (context && context.state !== "closed") await context.suspend().catch(() => {});
}
/** Goes on from there. */
export async function resumeOutput(): Promise<void> {
  paused = false;
  clearTimeout(rest);
  if (context && context.state !== "closed") await context.resume();
}
