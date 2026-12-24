// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { calculate } from "./calculate";
import { calculator } from "./toolbox";

class FakeWorker {
  static last: FakeWorker;
  onmessage?: (e: { data: unknown }) => void;
  onerror?: (e: { message: string; preventDefault(): void }) => void;
  terminate = vi.fn();
  postMessage = vi.fn();
  constructor() {
    FakeWorker.last = this;
  }
}
beforeEach(() => void vi.stubGlobal("Worker", FakeWorker));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const using = { room: 12_000, signal: new AbortController().signal, steps: [], args: {} };

it("ends the worker with the answer", async () => {
  const coming = calculator.use("calculate_js", { code: "1 + 1" }, using);
  expect(FakeWorker.last.postMessage).toHaveBeenCalledWith("1 + 1");
  FakeWorker.last.onmessage!({ data: { output: "2", ok: true } });
  expect(await coming).toEqual({ result: "2", ok: true, note: null });
  expect(FakeWorker.last.terminate).toHaveBeenCalled();
});
it("stops a script that doesn't end", async () => {
  vi.useFakeTimers();
  const coming = calculate("while (true);");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await coming).toMatchObject({ ok: false, output: expect.stringContaining("10 seconds") });
  expect(FakeWorker.last.terminate).toHaveBeenCalled();
});
it("stops with the answer it is for", async () => {
  const stop = new AbortController();
  const coming = calculate("while (true);", stop.signal);
  stop.abort();
  await expect(coming).rejects.toThrow();
  expect(FakeWorker.last.terminate).toHaveBeenCalled();
});
it("says so where no worker starts, and where there is nothing to run", async () => {
  const coming = calculate("1");
  FakeWorker.last.onerror!({ message: "blocked", preventDefault() {} });
  expect(await coming).toEqual({ output: "It didn't run: blocked", ok: false });
  expect(await calculator.use("calculate_js", {}, using)).toMatchObject({ ok: false });
});
