// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Sign } from "./turns";

/** Notes as [when in s, Hz, how long in s, how loud]. "Heard" falls and closes, "yours" rises and asks. */
const melodies: Record<Sign, readonly (readonly [number, number, number, number])[]> = {
  heard: [[0, 587, 0.16, 0.8], [0.07, 392, 0.26, 0.7]],
  yours: [[0, 523, 0.22, 0.7], [0.09, 784, 0.42, 0.8]],
  still: [[0, 196, 0.5, 0.5]],
  trouble: [[0, 330, 0.2, 1], [0.2, 262, 0.2, 1], [0.4, 196, 0.45, 1]],
};

/** Plays a sign: soft bells, made here, so that nothing has to be loaded in a tunnel. */
export function playSign(context: BaseAudioContext, to: AudioNode, sign: Sign, volume: number): void {
  if (volume <= 0) return;
  for (const [after, pitch, length, loud] of melodies[sign]) {
    const at = context.currentTime + 0.01 + after;
    // A bell: the tone, and an overtone that dies sooner.
    for (const [times, share, part] of [[1, 1, 1], [2.76, 0.18, 0.4]] as const) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      tone.frequency.value = pitch * times;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(volume * loud * share * 0.6, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length * part + 0.08);
      tone.connect(gain).connect(to);
      tone.start(at);
      tone.stop(at + length * part + 0.1);
    }
  }
}
