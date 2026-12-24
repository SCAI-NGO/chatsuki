// SPDX-License-Identifier: AGPL-3.0-or-later
import { startWorker } from "../../workers";
import type { Outcome } from "./evaluate";

/** How long a script may take. */
const longest = 10_000;

/** Runs a script in a worker of its own, which ends with the answer, after ten seconds, or when `signal` says so. */
export const calculate = (code: string, signal?: AbortSignal): Promise<Outcome> =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const worker = startWorker("calculator");
    const end = () => {
      worker.terminate();
      clearTimeout(late);
      signal?.removeEventListener("abort", stop);
    };
    const give = (outcome: Outcome) => {
      end();
      resolve(outcome);
    };
    const stop = () => {
      end();
      reject(signal!.reason);
    };
    const late = setTimeout(() => give({ output: `It was stopped after ${longest / 1000} seconds without a result.`, ok: false }), longest);
    signal?.addEventListener("abort", stop);
    worker.onmessage = ({ data }: MessageEvent<Outcome>) => give({ output: String(data.output), ok: data.ok === true });
    worker.onerror = (e) => {
      e.preventDefault();
      give({ output: `It didn't run: ${e.message || "the browser gives no reason."}`, ok: false });
    };
    worker.postMessage(code);
  });
