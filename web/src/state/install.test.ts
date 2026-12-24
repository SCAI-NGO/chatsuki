// SPDX-License-Identifier: AGPL-3.0-or-later
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { schemeFor } from "../theme/schemes";
import { placeOf } from "./install";

const web = join(import.meta.dirname, "../..");

describe("where Chatsuki runs", () => {
  it("is told apart by who makes the browser and whether it is touched", () => {
    expect(placeOf({ vendor: "Google Inc.", maxTouchPoints: 5 })).toBe("browser");
    expect(placeOf({ vendor: "", maxTouchPoints: 0 })).toBe("browser");
    expect(placeOf({ vendor: "Apple Computer, Inc.", maxTouchPoints: 5 })).toBe("iphone");
    expect(placeOf({ vendor: "Apple Computer, Inc.", maxTouchPoints: 0 })).toBe("mac");
    expect(placeOf({ vendor: "Apple Computer, Inc.", maxTouchPoints: 5, standalone: true })).toBe("app");
  });
});

describe("the manifest", () => {
  const manifest = JSON.parse(readFileSync(join(web, "public/manifest.json"), "utf8")) as { theme_color: string; background_color: string; icons: { src: string; sizes: string }[] };

  it("names icons that are there, at their size", () => {
    for (const { src, sizes } of manifest.icons) {
      const file = join(web, "public", src);
      expect(existsSync(file), src).toBe(true);
      const png = readFileSync(file);
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(sizes);
    }
  });

  it("opens in the colour of the app's bar", () => {
    const { side } = schemeFor(undefined, true).colours;
    expect([manifest.theme_color, manifest.background_color]).toEqual([side, side]);
  });
});
