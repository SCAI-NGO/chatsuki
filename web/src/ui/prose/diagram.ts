// SPDX-License-Identifier: AGPL-3.0-or-later
import mermaidUrl from "mermaid/dist/mermaid.min.js?url";
import type { Colours } from "../../theme/schemes";

export interface Picture {
  svg: string;
  width: number;
  height: number;
}

/** The app's colours, for Mermaid. The words are measured and drawn in the system's font: a picture can't have another. */
export const configFor = (c: Colours, dark: boolean) => ({
  startOnLoad: false,
  securityLevel: "strict",
  // A mistake in the text is said by the app, not drawn.
  suppressErrorRendering: true,
  // HTML inside a picture is drawn by some browsers only.
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  theme: "base",
  fontFamily: "system-ui, sans-serif",
  themeVariables: {
    darkMode: dark,
    fontFamily: "system-ui, sans-serif",
    background: c.bg,
    mainBkg: c.raise,
    primaryColor: c.tint,
    primaryTextColor: c.ink,
    primaryBorderColor: c.spot,
    secondaryColor: c.soft,
    secondaryTextColor: c.ink,
    secondaryBorderColor: c.line,
    tertiaryColor: c.side,
    tertiaryTextColor: c.ink,
    tertiaryBorderColor: c.line,
    lineColor: c.ink3,
    textColor: c.ink,
    titleColor: c.ink,
    edgeLabelBackground: c.soft,
    noteBkgColor: c.tint,
    noteTextColor: c.ink,
    noteBorderColor: c.spot,
  },
});

interface Drawer {
  draw(text: string, config: object): Promise<Picture | null>;
  end(): void;
}

/** Longer than any diagram takes that somebody would want to look at. */
const patience = 15_000;

async function openDrawer(): Promise<Drawer> {
  const mermaid = await fetch(mermaidUrl).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`Mermaid: ${r.status}`))));
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  // It has to have a size, or nothing in it can be measured.
  frame.className = "drawing-frame";
  frame.src = `/frames/diagram.html?${__FRAMES__}`;
  const waiting = new Map<number, (picture: Picture | null) => void>();
  const heard = ({ source, data }: MessageEvent) => {
    if (source !== frame.contentWindow) return;
    const { id, svg, width, height } = (data ?? {}) as Partial<Picture> & { id?: number };
    const tell = waiting.get(id!);
    waiting.delete(id!);
    tell?.(typeof svg === "string" && typeof width === "number" && typeof height === "number" ? { svg, width, height } : null);
  };
  addEventListener("message", heard);
  await new Promise((loaded) => {
    frame.addEventListener("load", loaded, { once: true });
    document.body.append(frame);
  });
  // The frame has no origin of its own that could be named, and gets nothing that is anybody's secret from it.
  const send = (message: object) => frame.contentWindow!.postMessage(message, "*");
  send({ mermaid });
  let last = 0;
  return {
    draw: (text, config) =>
      new Promise((resolve) => {
        const id = ++last;
        waiting.set(id, resolve);
        send({ id, text, config });
      }),
    end() {
      removeEventListener("message", heard);
      frame.remove();
      for (const tell of waiting.values()) tell(null);
    },
  };
}

let drawer: Promise<Drawer> | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;

function close(): void {
  clearTimeout(idle);
  void drawer?.then((d) => d.end(), () => {});
  drawer = undefined;
}

/**
 * A diagram as a picture; null where the text has a mistake in it, or takes too long. Mermaid is large, so it is
 * fetched with the first diagram and goes again when none has been drawn for a while.
 */
export async function drawDiagram(text: string, config: object): Promise<Picture | null> {
  clearTimeout(idle);
  drawer ??= openDrawer();
  let mine: Drawer;
  try {
    mine = await drawer;
  } catch (e) {
    console.warn(e);
    close();
    return null;
  }
  let late: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<undefined>((done) => {
    late = setTimeout(() => done(undefined), patience);
  });
  const picture = await Promise.race([mine.draw(text, config), tooLate]);
  clearTimeout(late);
  if (picture === undefined) {
    // It may be stuck; the next one gets a new frame.
    close();
    return null;
  }
  clearTimeout(idle);
  idle = setTimeout(close, 60_000);
  return picture;
}
