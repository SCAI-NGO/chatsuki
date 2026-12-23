// SPDX-License-Identifier: AGPL-3.0-or-later

/** Samples from -1 to 1 as a WAV file with 16 bits each. */
export function wav(samples: Float32Array, rate = 16_000): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const word = (at: number, letters: string) => [...letters].forEach((l, n) => view.setUint8(at + n, l.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  word(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, n) => {
    const held = Math.max(-1, Math.min(1, s));
    view.setInt16(44 + n * 2, held * (held < 0 ? 0x8000 : 0x7fff), true);
  });
  return new Blob([view], { type: "audio/wav" });
}
