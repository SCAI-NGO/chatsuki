// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAnew, startVersion, useVersion } from "./version";

class Worker extends EventTarget {
  postMessage = vi.fn();
}
class Registration extends EventTarget {
  installing: Worker | null = null;
  waiting: Worker | null = null;
  active: Worker | null = null;
  update = vi.fn(async () => {});
}
class Container extends EventTarget {
  controller: Worker | null = null;
  ready = new Promise<void>(() => {});
  registration = new Registration();
  register = vi.fn(async () => this.registration);
}

let container: Container;
const leave = vi.fn(async () => {});
const settle = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
  leave.mockClear();
  useVersion.setState({ kept: false, fresh: false, later: false });
  container = new Container();
  Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
});
afterEach(() => void Reflect.deleteProperty(navigator, "serviceWorker"));

describe("the app's files", () => {
  it("are kept after the first visit, which isn't a newer version", async () => {
    const first = new Worker();
    container.registration.installing = first;
    await startVersion(true, leave);
    expect(container.register).toHaveBeenCalledWith("/sw.js", { updateViaCache: "none" });
    expect(useVersion.getState()).toMatchObject({ kept: false, fresh: false });
    [container.registration.installing, container.registration.active, container.controller] = [null, first, first];
    first.dispatchEvent(new Event("statechange"));
    container.dispatchEvent(new Event("controllerchange"));
    expect(useVersion.getState()).toMatchObject({ kept: true, fresh: false });
    expect(leave).not.toHaveBeenCalled();
  });

  it("wait in a newer version until somebody loads it, which every window does", async () => {
    container.controller = container.registration.active = new Worker();
    await startVersion(true, leave);
    const next = new Worker();
    container.registration.installing = next;
    container.registration.dispatchEvent(new Event("updatefound"));
    expect(useVersion.getState().fresh).toBe(false);
    [container.registration.installing, container.registration.waiting] = [null, next];
    next.dispatchEvent(new Event("statechange"));
    expect(useVersion.getState().fresh).toBe(true);
    loadAnew();
    expect(next.postMessage).toHaveBeenCalledWith("take over");
    expect(leave).not.toHaveBeenCalled();
    container.dispatchEvent(new Event("controllerchange"));
    expect(leave).toHaveBeenCalledOnce();
  });

  it("are looked for again when somebody comes back after an hour", async () => {
    container.controller = container.registration.active = new Worker();
    await startVersion(true, leave);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(container.registration.update).not.toHaveBeenCalled();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3_700_000);
    document.dispatchEvent(new Event("visibilitychange"));
    now.mockRestore();
    expect(container.registration.update).toHaveBeenCalled();
  });

  it("aren't kept while developing, or where the browser refuses", async () => {
    await startVersion(false, leave);
    expect(container.register).not.toHaveBeenCalled();
    container.register.mockRejectedValueOnce(new Error("SecurityError"));
    await startVersion(true, leave);
    expect(useVersion.getState().kept).toBe(false);
    Reflect.deleteProperty(navigator, "serviceWorker");
    await startVersion(true, leave);
    await settle();
  });
});
