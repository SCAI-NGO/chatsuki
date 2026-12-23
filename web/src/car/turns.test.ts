// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Ports, Turns } from "./turns";

const breath = 576;
let log: string[];
let rules: { pause: number; done: number; open: number; breath: number; barge: number; mayBarge: boolean };
let hears: (piece: string) => Promise<string>;
let turns: Turns<string>;

beforeEach(() => {
  vi.useFakeTimers();
  log = [];
  rules = { pause: 1_700, done: 0.6, open: 2.2, breath, barge: 450, mayBarge: false };
  hears = async (p) => p;
  const note = (what: string) => () => void log.push(what);
  const ports: Ports<string> = {
    open: note("open"),
    close: note("close"),
    flush: note("flush"),
    transcribe: (p) => hears(p),
    say: (text, again) => void log.push(`${again ? "instead" : "say"}: ${text}`),
    retry: note("retry"),
    hold: note("hold"),
    go: note("go"),
    quiet: note("quiet"),
    withdraw: note("withdraw"),
    spoken: () => "There is a lighthouse keeper who waters his plants.",
    sign: (s) => void log.push(`sign ${s}`),
  };
  turns = new Turns(ports, () => rules);
  turns.start();
});
afterEach(() => {
  turns.leave();
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Somebody says that and falls silent for a breath. */
const speak = async (text: string) => {
  turns.started();
  await pass(500);
  turns.closed(text);
  await pass(0);
};
const phase = () => turns.state.phase;
const ask = async (text = "How are you?") => {
  await speak(text);
  await pass(1_700);
};

describe("the end of a turn", () => {
  it("comes soon after a sentence that sounds finished", async () => {
    await speak("Tell me something nice.");
    expect(phase()).toBe("waiting");
    await pass(1_700 * 0.6 - breath - 10);
    expect(phase()).toBe("waiting");
    await pass(20);
    expect(phase()).toBe("thinking");
    expect(log).toEqual(["open", "sign heard", "say: Tell me something nice."]);
  });

  it("waits longer after “and, um”, and takes both pieces as one", async () => {
    await speak("Something quick, and, um...");
    await pass(1_700 * 2.2 - breath - 10);
    expect(phase()).toBe("waiting");
    await speak("no oven.");
    await pass(1_700);
    expect(log).toContain("say: Something quick, and, um no oven.");
  });

  it("follows a pause that was changed meanwhile", async () => {
    rules.pause = 4_000;
    await speak("no full stop here");
    await pass(3_000);
    expect(phase()).toBe("waiting");
    await pass(500);
    expect(phase()).toBe("thinking");
  });

  it("goes out once a slow transcription is there", async () => {
    hears = (p) => new Promise((done) => setTimeout(() => done(p), 5_000));
    await speak("Hello.");
    await pass(4_900);
    expect(phase()).toBe("waiting");
    await pass(200);
    expect(phase()).toBe("thinking");
  });

  it("isn't one when nothing was said", async () => {
    await speak(" ");
    expect(phase()).toBe("listening");
    turns.started();
    turns.misfired();
    expect(phase()).toBe("listening");
    expect(log).toEqual(["open"]);
  });

  it("comes at once with a tap", async () => {
    turns.started();
    turns.tap();
    expect(log).toContain("flush");
    turns.closed("something quick, and");
    await pass(0);
    expect(phase()).toBe("thinking");
  });
});

describe("a turn taken too early", () => {
  it("goes on, and the reply is asked for anew", async () => {
    await ask("What should I drink with that?");
    await speak("Oh, and nothing with alcohol.");
    expect(log.slice(-2)).toEqual(["hold", "withdraw"]);
    await pass(1_700);
    expect(log.at(-1)).toBe("instead: What should I drink with that? Oh, and nothing with alcohol.");
    expect(phase()).toBe("thinking");
  });

  it("isn't one because of a cough", async () => {
    await ask();
    await speak("");
    expect(phase()).toBe("thinking");
    expect(log.slice(-2)).toEqual(["hold", "go"]);
  });

  it("goes back to a reply that ended meanwhile", async () => {
    await ask();
    turns.started();
    turns.finished();
    turns.misfired();
    expect(phase()).toBe("listening");
  });
});

describe("the reply", () => {
  it("closes the microphone while it is spoken, then opens it", async () => {
    await ask();
    turns.sound();
    expect(phase()).toBe("speaking");
    expect(log.at(-1)).toBe("close");
    turns.finished();
    expect(phase()).toBe("listening");
    expect(log.at(-1)).toBe("sign yours");
    await pass(300);
    expect(log.at(-1)).toBe("open");
  });

  it("ends with a tap", async () => {
    await ask();
    turns.sound();
    turns.tap();
    expect(log.slice(-2)).toEqual(["withdraw", "sign yours"]);
    expect(phase()).toBe("listening");
  });

  it("says that it is still coming", async () => {
    await ask();
    await pass(7_100);
    expect(log.filter((l) => l === "sign still")).toHaveLength(2);
  });

  it("that failed comes again with a tap", async () => {
    await ask();
    turns.failed();
    expect(turns.state).toMatchObject({ phase: "trouble", trouble: "answer" });
    turns.tap();
    expect(log.at(-1)).toBe("retry");
    expect(phase()).toBe("thinking");
  });
});

describe("talking over the persona", () => {
  const talking = async () => {
    rules.mayBarge = true;
    await ask();
    turns.sound();
    log = [];
  };

  it("does nothing while it is off", async () => {
    await ask();
    turns.sound();
    turns.started();
    await pass(1_000);
    expect(phase()).toBe("speaking");
  });

  it("takes the turn", async () => {
    await talking();
    await speak("Stop, the long version please.");
    expect(log).toEqual(["hold", "withdraw"]);
    await pass(1_700);
    expect(log.at(-1)).toBe("say: Stop, the long version please.");
  });

  it("isn't a nod, nor a short noise", async () => {
    await talking();
    await speak("Mhm, okay.");
    expect(phase()).toBe("speaking");
    expect(log).toEqual(["hold", "go"]);
    turns.started();
    await pass(200);
    turns.misfired();
    await pass(1_000);
    expect(log).toEqual(["hold", "go"]);
  });

  it("isn't the persona's own voice, and ends when that keeps coming back", async () => {
    await talking();
    await speak("a lighthouse keeper");
    expect(phase()).toBe("speaking");
    await speak("waters his plants");
    expect(phase()).toBe("speaking");
    expect(turns.state.echoes).toBe(true);
    expect(log).toContain("close");
  });
});

describe("pause and trouble", () => {
  it("rests and goes on where it was", async () => {
    await ask();
    turns.sound();
    turns.pause();
    expect(phase()).toBe("paused");
    turns.tap();
    expect(phase()).toBe("speaking");
    expect(log.slice(-2)).toEqual(["hold", "go"]);
  });

  it("keeps what was said before the pause", async () => {
    await speak("something quick, and");
    turns.pause();
    await pass(60_000);
    expect(phase()).toBe("paused");
    turns.resume();
    await pass(4_000);
    expect(log.at(-1)).toBe("say: something quick, and");
  });

  it("tries a transcription twice, then keeps the words for a tap", async () => {
    let broken = true;
    const tried = vi.fn();
    hears = async (p) => {
      tried();
      if (broken) throw new Error("no network");
      return p;
    };
    await speak("Hello.");
    await pass(1_000);
    expect(tried).toHaveBeenCalledTimes(2);
    expect(turns.state).toMatchObject({ phase: "trouble", trouble: "hearing" });
    broken = false;
    turns.tap();
    await pass(2_000);
    expect(log.at(-1)).toBe("say: Hello.");
  });

  it("says when the microphone is gone, and opens it again", () => {
    turns.lost();
    expect(turns.state.trouble).toBe("microphone");
    turns.tap();
    expect(log.at(-1)).toBe("open");
    expect(phase()).toBe("listening");
  });

  it("leaves a reply to be written when the mode is left", async () => {
    await ask();
    turns.leave();
    expect(log.slice(-2)).toEqual(["close", "quiet"]);
    turns.finished();
    expect(phase()).toBe("off");
  });
});
