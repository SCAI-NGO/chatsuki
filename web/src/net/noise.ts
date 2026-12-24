// SPDX-License-Identifier: AGPL-3.0-or-later
import { startWorker } from "../workers";

let running: Worker | undefined;

/** The worker for calls through a computer at home: one for all connections, and another one after it has failed. */
export function noiseWorker(): Worker {
  if (running) return running;
  const worker = startWorker("home");
  worker.onerror = () => {
    worker.terminate();
    if (running === worker) running = undefined;
  };
  return (running = worker);
}
