// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Tuning } from "./tuning";

/** What there is to hear at one moment, each value from 0 to 1. */
export interface Heard {
  /** The loudness (RMS), as the orb shows it: up fast, down slowly. */
  level: number;
  /** The loudest of the last moment. */
  peak: number;
  /** From the lowest to the highest band. */
  bands: Float32Array;
}

export const bandCount = 28;
/** Where speech is. Below it is the car. */
const [lowest, highest] = [90, 9_000];

/** Decibels per frequency bin, as an AnalyserNode gives them, in bands that are equally wide to the ear. */
export function bandsOf(decibels: Float32Array, sampleRate: number, into: Float32Array): void {
  const perBin = sampleRate / 2 / decibels.length;
  const step = (highest / lowest) ** (1 / into.length);
  for (let i = 0, from = lowest; i < into.length; i++, from *= step) {
    // A band narrower than a bin lies between two of them.
    const [a, b] = [from / perBin, (from * step) / perBin];
    let most = -Infinity;
    for (let bin = Math.ceil(a); bin <= b && bin < decibels.length; bin++) most = Math.max(most, decibels[bin]!);
    if (most === -Infinity) {
      const at = Math.min(decibels.length - 1, (a + b) / 2);
      const [l, r] = [decibels[Math.floor(at)]!, decibels[Math.min(decibels.length - 1, Math.ceil(at))]!];
      most = l + (r - l) * (at % 1);
    }
    // A voice loses some 6 dB with every octave above 500 Hz; without giving them back only the lowest bands would move.
    const lift = Math.max(0, Math.log2(from / 500)) * 5;
    const v = (most + lift + 78) / 50;
    into[i] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) ** 1.6 : 0;
  }
}

export function loudnessOf(samples: Float32Array, { floor, top }: Pick<Tuning["meter"], "floor" | "top">): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  const db = 10 * Math.log10(sum / samples.length || 1e-12);
  return Math.min(1, Math.max(0, (db - floor) / (top - floor)));
}

/** Follows a sound as a meter with a needle does. */
export class Meter implements Heard {
  level = 0;
  peak = 0;
  readonly bands = new Float32Array(bandCount);
  private held = 0;
  private readonly fresh = new Float32Array(bandCount);
  private samples = new Float32Array(0);
  private decibels = new Float32Array(0);

  constructor(private readonly tuning: () => Tuning["meter"]) {}

  /** One frame later. Without a source it falls to rest. */
  read(source: AnalyserNode | null, dt: number): void {
    if (!source) {
      this.follow(0, null, dt);
      return;
    }
    if (this.samples.length !== source.fftSize) this.samples = new Float32Array(source.fftSize);
    if (this.decibels.length !== source.frequencyBinCount) this.decibels = new Float32Array(source.frequencyBinCount);
    source.getFloatTimeDomainData(this.samples as Float32Array<ArrayBuffer>);
    source.getFloatFrequencyData(this.decibels as Float32Array<ArrayBuffer>);
    bandsOf(this.decibels, source.context.sampleRate, this.fresh);
    this.follow(loudnessOf(this.samples, this.tuning()), this.fresh, dt);
  }

  follow(loudness: number, bands: Float32Array | null, dt: number): void {
    const { attack, release, hold } = this.tuning();
    const share = (seconds: number) => 1 - Math.exp(-dt / Math.max(0.001, seconds));
    this.level += (loudness - this.level) * share(loudness > this.level ? attack : release);
    if (this.level >= this.peak) {
      this.peak = this.level;
      this.held = 0;
    } else if ((this.held += dt) > hold) this.peak = Math.max(this.level, this.peak - dt * 0.7);
    for (let i = 0; i < this.bands.length; i++) {
      const to = bands?.[i] ?? 0;
      this.bands[i]! += (to - this.bands[i]!) * share(to > this.bands[i]! ? 0.025 : 0.14);
    }
  }
}
