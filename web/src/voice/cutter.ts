// SPDX-License-Identifier: AGPL-3.0-or-later

export const sensitivities = ["low", "medium", "high"] as const;
/** How sure it has to be that somebody speaks. */
export type Sensitivity = (typeof sensitivities)[number];

export const rate = 16_000;
/** What the model looks at in one go: 96 ms. */
export const frameSize = 1536;
export const frameMs = (frameSize / rate) * 1000;

// Chatsundere's, tuned there on devices. Not the values of the library the model comes from.
const levels: Readonly<Record<Sensitivity, { begins: number; ends: number; frames: number }>> = {
  low: { begins: 0.5, ends: 0.35, frames: 3 },
  medium: { begins: 0.65, ends: 0.5, frames: 5 },
  high: { begins: 0.8, ends: 0.6, frames: 5 },
};

/** The silence that ends what somebody says, in ms: shorter gets jumpy. */
export const pause = { least: 576, most: 11_520, usual: 1728 } as const;
/** Kept from before the first sound was noticed, so that no syllable is missing. */
const beforeFrames = Math.floor(800 / frameMs);

/** Something somebody has said. */
export interface Spoken {
  pcm: Float32Array<ArrayBuffer>;
  seconds: number;
  /** Its words, if they were asked for while it was said. Rejects if none came: then send the recording. */
  words?: Promise<string>;
}

export interface Hears {
  onStart(): void;
  /** Somebody has said something and then nothing for the length of the pause. */
  onEnd(spoken: Spoken): void;
  /** What began was too short to be speech. */
  onMisfire(): void;
  /** How much of the closing pause has passed, 0 to 1. */
  onPause?(share: number): void;
  /** The sound of what is being said, from its beginning, as soon as it is clear that it is speech. */
  onSound?(samples: Float32Array): void;
}

export function joined(frames: readonly Float32Array[]): Float32Array<ArrayBuffer> {
  const all = new Float32Array(frames.reduce((sum, f) => sum + f.length, 0));
  let at = 0;
  for (const f of frames) {
    all.set(f, at);
    at += f.length;
  }
  return all;
}

/** Cuts what a microphone hears into what is said, by how likely each frame is speech. */
export class Cutter {
  private frames: Float32Array[] = [];
  private speaking = false;
  /** Frames of speech since it began. */
  private spoken = 0;
  private silent = 0;
  /** How many of the frames were given to `onSound`. */
  private told = 0;
  private readonly hears: Hears;
  sensitivity: Sensitivity;
  pauseMs: number;

  constructor(hears: Hears, sensitivity: Sensitivity, pauseMs: number) {
    this.hears = hears;
    this.sensitivity = sensitivity;
    this.pauseMs = pauseMs;
  }

  /** `speech`: 0 to 1. */
  feed(frame: Float32Array, speech: number): void {
    const level = levels[this.sensitivity];
    this.frames.push(frame);
    if (speech >= level.begins) {
      this.spoken++;
      if (this.silent) this.hears.onPause?.(0);
      this.silent = 0;
      if (!this.speaking) {
        this.speaking = true;
        this.hears.onStart();
      }
    }
    if (this.spoken >= level.frames) {
      for (const f of this.frames.slice(this.told)) this.hears.onSound?.(f);
      this.told = this.frames.length;
    }
    if (this.speaking && speech < level.ends) {
      this.silent++;
      const passed = this.silent * frameMs;
      // At a slightly shorter pause than asked for, as frames have a length.
      if (passed + frameMs > this.pauseMs) return this.end();
      this.hears.onPause?.(passed / this.pauseMs);
    }
    if (!this.speaking) this.frames.splice(0, this.frames.length - beforeFrames);
  }

  /** Ends what is being said now, if anything is. */
  end(): void {
    const { frames, speaking, spoken } = this;
    this.drop();
    if (!speaking) return;
    if (spoken < levels[this.sensitivity].frames) return this.hears.onMisfire();
    const pcm = joined(frames);
    this.hears.onEnd({ pcm, seconds: pcm.length / rate });
  }

  drop(): void {
    this.frames = [];
    this.speaking = false;
    this.spoken = 0;
    this.silent = 0;
    this.told = 0;
  }
}

/** Brings samples of any rate down to 16 kHz, in frames; each new sample is the mean of those it stands for. */
export class Resampler {
  private readonly step: number;
  private frame = new Float32Array(frameSize);
  private filled = 0;
  private sum = 0;
  private count = 0;
  private passed = 0;

  constructor(from: number) {
    this.step = from / rate;
  }

  feed(samples: Float32Array, onFrame: (frame: Float32Array<ArrayBuffer>) => void): void {
    for (const s of samples) {
      this.sum += s;
      this.count++;
      this.passed++;
      // A rate below 16 kHz gives some samples more than once.
      while (this.passed >= this.step) {
        this.passed -= this.step;
        this.frame[this.filled++] = this.count ? this.sum / this.count : s;
        this.sum = 0;
        this.count = 0;
        if (this.filled < frameSize) continue;
        onFrame(this.frame);
        this.frame = new Float32Array(frameSize);
        this.filled = 0;
      }
    }
  }

  /** What is left of a frame. */
  rest(): Float32Array<ArrayBuffer> {
    return this.frame.slice(0, this.filled);
  }
}
