// SPDX-License-Identifier: AGPL-3.0-or-later

// Runs in the browser's audio thread and only passes on what the microphone hears, in packets of about 40 ms.
declare const registerProcessor: (name: string, processor: unknown) => void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

const size = 2048;
registerProcessor(
  "tap",
  class extends AudioWorkletProcessor {
    private packet = new Float32Array(size);
    private filled = 0;

    process([input]: Float32Array[][]): boolean {
      for (const s of input?.[0] ?? []) {
        this.packet[this.filled++] = s;
        if (this.filled < size) continue;
        this.port.postMessage(this.packet, [this.packet.buffer]);
        this.packet = new Float32Array(size);
        this.filled = 0;
      }
      return true;
    }
  },
);
