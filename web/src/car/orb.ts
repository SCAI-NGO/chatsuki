// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Rgb } from "../theme/colour";
import { bandCount, type Heard } from "./levels";
import type { Tuning } from "./tuning";
import type { Phase } from "./turns";

export interface OrbColours {
  /** Almost black: the ground. */
  night: Rgb;
  me: Rgb;
  them: Rgb;
  trouble: Rgb;
}

export interface OrbInput {
  phase: Phase;
  /** The microphone and the persona's voice. */
  mine: Heard;
  theirs: Heard;
  /** Whether the microphone is open. */
  open: boolean;
  /** How much of the pause that ends a turn is over, from 0 to 1; null: none runs. */
  pause: number | null;
}

/** The whole canvas, and in it the middle of the orb and the radius that everything keeps to. */
export interface Place {
  width: number;
  height: number;
  x: number;
  y: number;
  unit: number;
}

const full = Math.PI * 2;
const mixed = (a: Rgb, b: Rgb, share: number): Rgb => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share];
const css = ([r, g, b]: Rgb, alpha = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha.toFixed(3)})`;
const white: Rgb = [255, 255, 255];
/** From a to b in about `seconds`, whatever the frame rate. */
const toward = (a: number, b: number, dt: number, seconds: number) => a + (b - a) * (1 - Math.exp(-dt / seconds));

/** How present each side is, and how fast the two points circle, by phase. The open microphone always shows. */
const scenes: Record<Phase, { me: number; them: number; pace: number; hot: number }> = {
  off: { me: 0, them: 0, pace: 0.2, hot: 0 },
  listening: { me: 0.62, them: 0.12, pace: 0.5, hot: 0 },
  hearing: { me: 1, them: 0.08, pace: 0.9, hot: 0 },
  waiting: { me: 0.8, them: 0.18, pace: 0.6, hot: 0 },
  thinking: { me: 0.3, them: 0.62, pace: 3.4, hot: 1 },
  speaking: { me: 0.22, them: 1, pace: 0.9, hot: 0 },
  paused: { me: 0.06, them: 0.06, pace: 0.12, hot: 0 },
  trouble: { me: 0.1, them: 0.1, pace: 0.12, hot: 0 },
};

const corners = 168;
const frames = 64;

/** One side's lines: closed curves around the orb, each showing the spectrum a moment later than the one inside it. */
class Band {
  presence = 0;
  /** The last spectra, one after the other in a ring. */
  private readonly past = new Float32Array(frames * bandCount);
  private readonly ages = new Float32Array(frames).fill(1e3);
  private at = 0;
  private readonly push = new Float32Array(corners);
  private readonly even = new Float32Array(bandCount);

  constructor(
    private readonly folds: number,
    private readonly seed: number,
  ) {}

  /** `soft`: how many bands flow into each other, so that the line is a wave and not a saw. */
  hear(bands: Float32Array, soft: number, dt: number): void {
    const wide = Math.ceil(soft * 2.5);
    for (let i = 0; i < bandCount; i++) {
      let [sum, weight] = [0, 0];
      for (let j = -wide; j <= wide; j++) {
        // Mirrored at both ends, as the line itself is.
        const at = Math.abs(i + j);
        const w = Math.exp(-(j * j) / (2 * soft * soft + 1e-6));
        sum += bands[at < bandCount ? at : 2 * (bandCount - 1) - at]! * w;
        weight += w;
      }
      this.even[i] = sum / weight;
    }
    for (let i = 0; i < frames; i++) this.ages[i]! += dt;
    // Faster screens fill it sooner; a ripple longer than the ring ends at its oldest spectrum.
    this.at = (this.at + 1) % frames;
    this.ages[this.at] = 0;
    this.past.set(this.even, this.at * bandCount);
  }

  /** Where the spectrum of `age` seconds ago pushes the line, for each corner. */
  private pushes(age: number, turn: number): Float32Array {
    let n = 0;
    while (n < frames - 1 && this.ages[(this.at - n + frames) % frames]! < age) n++;
    const row = ((this.at - n + frames) % frames) * bandCount;
    for (let c = 0; c < corners; c++) {
      // Low tones on the tips, high ones in the valleys between them, mirrored, so that the curve closes.
      const fold = ((((c / corners + turn) * this.folds) % 1) + 1) % 1;
      const place = Math.abs(fold * 2 - 1) * (bandCount - 1);
      const low = Math.floor(place);
      const soft = (1 - Math.cos((place - low) * Math.PI)) / 2;
      const a = this.past[row + low]!;
      this.push[c] = a + ((this.past[row + Math.min(bandCount - 1, low + 1)] ?? a) - a) * soft;
    }
    return this.push;
  }

  draw(g: CanvasRenderingContext2D, unit: number, orb: number, time: number, colour: Rgb, partner: Rgb, look: Tuning["look"]): void {
    const p = this.presence;
    if (p < 0.02) return;
    const lines = Math.max(3, Math.round(look.lines * (0.3 + 0.7 * p)));
    const inner = Math.max(orb + unit * 0.05, unit * (0.4 + 0.09 * p));
    const wide = unit * (0.03 + 0.15 * p);
    const turn = (time * look.spin) / 60 + this.seed;
    const s = this.seed * 7;
    for (let l = 0; l < lines; l++) {
      const t = l / (lines - 1);
      const push = this.pushes(t * look.ripple, turn);
      g.beginPath();
      for (let c = 0; c <= corners; c++) {
        const k = c % corners;
        const a = (k / corners) * full;
        const own = Math.sin(2 * a + time * 0.55 + s + t * 1.1) * 0.5 + Math.sin(3 * a - time * 0.41 + s * 2 + t * 1.7) * 0.36 + Math.sin(5 * a + time * 0.7 + s * 3 - t) * 0.14;
        // The band is a twisted ribbon: where this passes zero its lines meet and change sides.
        const twist = 0.42 + 0.62 * Math.sin(2 * a - time * 0.33 + s) * Math.cos(a + time * 0.21 + s);
        const free = inner + wide * (0.5 + (t - 0.5) * twist * 1.6) + unit * (look.drift * own * (0.35 + 0.65 * p) * 0.55 + look.reach * push[k]! * p * (0.18 + 0.42 * t));
        // Loud as it may be, it stays inside the circle of the two points.
        const over = free / unit - 0.7;
        const r = over > 0 ? unit * (0.7 + 0.22 * Math.tanh(over / 0.22)) : free;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (c === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      const edge = l === 0 || l === lines - 1;
      const line = mixed(colour, partner, t * 0.4);
      if (edge && look.glow > 0) {
        g.strokeStyle = css(line, 0.16 * p * look.glow);
        g.lineWidth = unit * 0.026;
        g.stroke();
      }
      g.strokeStyle = css(edge ? mixed(line, white, 0.3) : line, (edge ? 0.92 : 0.3) * (0.22 + 0.78 * p));
      g.lineWidth = Math.max(0.8, unit * (edge ? 0.0062 : 0.0034));
      g.stroke();
    }
  }
}

interface Spark {
  a: number;
  r: number;
  speed: number;
  left: number;
  life: number;
  colour: Rgb;
}

/** The picture of the mode: an orb that is as large as the voice is loud, inside bands that have the voice's shape. */
export class Orb {
  private readonly mine = new Band(4, 0.13);
  private readonly theirs = new Band(3, 0.61);
  private time = 0;
  private angle = -0.4;
  private pace = 0.5;
  private hot = 0;
  private open = 0;
  private trouble = 0;
  private dim = 0;
  private pause = 0;
  private flash = 0;
  private last = 0;
  private sparks: Spark[] = [];

  constructor(
    private readonly tuning: () => Tuning,
    /** For those who asked their system for less motion: nothing moves by itself, only with a voice. */
    private readonly still: () => boolean = () => false,
  ) {}

  /** A ring runs outward: somebody tapped, or the turn changed. */
  pulse(): void {
    this.flash = 1;
  }

  draw(g: CanvasRenderingContext2D, place: Place, dt: number, now: OrbInput, colours: OrbColours): void {
    const { width, height, x: cx, y: cy, unit } = place;
    const { look: chosen } = this.tuning();
    const look = this.still() ? { ...chosen, drift: chosen.drift * 0.6, spin: 0, sparks: 0 } : chosen;
    const step = Math.min(dt, 0.1);
    const scene = scenes[now.phase];
    if (!this.still()) this.time += step;
    this.mine.presence = toward(this.mine.presence, now.open ? scene.me : Math.min(0.05, scene.me), step, 0.22);
    this.theirs.presence = toward(this.theirs.presence, scene.them, step, 0.28);
    this.pace = toward(this.pace, scene.pace, step, 0.5);
    this.hot = toward(this.hot, scene.hot, step, 0.4);
    this.open = toward(this.open, now.open ? 1 : 0, step, 0.15);
    this.trouble = toward(this.trouble, now.phase === "trouble" ? 1 : 0, step, 0.3);
    this.dim = toward(this.dim, now.phase === "paused" || now.phase === "off" ? 1 : 0, step, 0.3);
    this.pause = now.pause ?? 0;
    this.flash = Math.max(0, this.flash - step * 1.5);
    if (!this.still()) this.angle += step * this.pace;
    this.mine.hear(now.mine.bands, look.soft, step);
    this.theirs.hear(now.theirs.bands, look.soft, step);

    const total = this.mine.presence + this.theirs.presence;
    const side = total < 0.01 ? 0.5 : this.theirs.presence / total;
    const me = mixed(colours.me, colours.trouble, this.trouble);
    const them = mixed(colours.them, colours.trouble, this.trouble);
    // Between the two, where a mixture would be grey, it keeps its strength.
    const main = mixed(me, them, side < 0.5 ? 2 * side * side : 1 - 2 * (1 - side) ** 2);
    const loud = now.phase === "speaking" ? now.theirs : now.phase === "thinking" || now.phase === "paused" ? null : now.mine;
    const breath = this.still() ? 0 : Math.sin(this.time * (1.4 + this.hot * 2.4)) * (0.02 + this.hot * 0.035);
    const level = loud?.level ?? 0;
    const orb = unit * 0.27 * (1 + breath + look.pump * level);
    const light = 1 - this.dim * 0.55;

    g.globalCompositeOperation = "source-over";
    g.fillStyle = css(colours.night);
    g.fillRect(0, 0, width, height);
    g.save();
    g.translate(cx, cy);
    g.globalCompositeOperation = "lighter";

    // The air around it glows with the voice.
    const air = g.createRadialGradient(0, 0, orb * 0.6, 0, 0, unit * (1.6 + 0.6 * level));
    const airy = look.glow * light;
    air.addColorStop(0, css(main, (0.3 + 0.32 * level) * airy));
    air.addColorStop(0.4, css(main, (0.12 + 0.12 * level) * airy));
    air.addColorStop(1, css(main, 0));
    g.fillStyle = air;
    g.fillRect(-cx, -cy, width, height);

    if (this.flash > 0) {
      g.strokeStyle = css(main, this.flash * 0.5);
      g.lineWidth = unit * 0.012 * this.flash + 0.5;
      g.beginPath();
      g.arc(0, 0, orb + (1 - this.flash) * unit * 0.75, 0, full);
      g.stroke();
    }

    g.globalAlpha = light;
    this.mine.draw(g, unit, orb, this.time, me, mixed(me, them, 0.35), look);
    this.theirs.draw(g, unit, orb, this.time, them, mixed(them, white, 0.45), look);
    this.throwSparks(g, unit, orb, step, level, main, look.sparks);
    this.points(g, unit, now, me, them, look.glow);
    g.globalAlpha = 1;

    this.ball(g, unit, orb, main, me, them, light);
    this.rings(g, unit, orb, loud?.peak ?? 0, look.pump, me);
    g.restore();
  }

  private ball(g: CanvasRenderingContext2D, unit: number, r: number, main: Rgb, me: Rgb, them: Rgb, light: number): void {
    const shade = mixed(main, [0, 0, 0], 1 - light);
    g.globalCompositeOperation = "source-over";
    const body = g.createRadialGradient(-r * 0.32, -r * 0.36, r * 0.04, 0, 0, r);
    body.addColorStop(0, css(mixed(shade, white, 0.92 * light)));
    body.addColorStop(0.3, css(mixed(shade, white, 0.6 * light)));
    body.addColorStop(0.72, css(mixed(shade, white, 0.1)));
    body.addColorStop(0.95, css(mixed(shade, [0, 0, 0], 0.22)));
    body.addColorStop(1, css(mixed(shade, white, 0.4 * light)));
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, 0, r, 0, full);
    g.fill();
    if (this.hot < 0.02) return;
    // Thinking: both colours stir inside.
    g.save();
    g.clip();
    g.fillStyle = css(mixed(main, [0, 0, 0], 0.72), 0.85 * this.hot);
    g.fillRect(-r, -r, r * 2, r * 2);
    g.globalCompositeOperation = "lighter";
    for (let i = 0; i < 4; i++) {
      // They chase each other and never meet, or their light would add up to white.
      const a = this.time * 1.9 + (i * full) / 4 + Math.sin(this.time * 1.3 + i) * 0.35;
      const away = r * (0.55 + 0.16 * Math.sin(this.time * 2.3 + i * 2));
      const [x, y] = [Math.cos(a) * away, Math.sin(a) * away];
      const blob = g.createRadialGradient(x, y, 0, x, y, r * 0.8);
      const colour = i % 2 ? me : them;
      blob.addColorStop(0, css(colour, 0.7 * this.hot));
      blob.addColorStop(1, css(colour, 0));
      g.fillStyle = blob;
      g.fillRect(-r, -r, r * 2, r * 2);
    }
    g.restore();
    g.strokeStyle = css(mixed(them, white, 0.5), 0.8 * this.hot);
    g.lineWidth = unit * 0.006;
    g.stroke();
  }

  private rings(g: CanvasRenderingContext2D, unit: number, orb: number, peak: number, pump: number, me: Rgb): void {
    g.globalCompositeOperation = "lighter";
    // The peak: where the orb was at its largest.
    const at = Math.max(orb, unit * 0.27 * (1 + pump * peak)) + unit * 0.018;
    if (peak > 0.04) {
      g.strokeStyle = css(white, 0.2 + 0.5 * peak);
      g.lineWidth = Math.max(1, unit * 0.005);
      g.beginPath();
      g.arc(0, 0, at, 0, full);
      g.stroke();
    }
    if (this.pause <= 0) return;
    // What is left of the pause; it shrinks to the top.
    const r = orb + unit * 0.06;
    g.lineCap = "round";
    for (const [width, alpha] of [[0.045, 0.25], [0.014, 1]] as const) {
      g.strokeStyle = css(mixed(me, white, 0.55), alpha);
      g.lineWidth = unit * width;
      g.beginPath();
      g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + full * (1 - Math.min(1, this.pause)));
      g.stroke();
    }
    g.lineCap = "butt";
  }

  /** The two who talk. Whoever has the word shines; the user's is hollow while the microphone is closed. */
  private points(g: CanvasRenderingContext2D, unit: number, now: OrbInput, me: Rgb, them: Rgb, glow: number): void {
    const one = (angle: number, colour: Rgb, on: number, level: number, filled: number) => {
      const r = unit * 0.95;
      const tail = 0.12 + Math.min(1.4, this.pace * 0.38);
      for (let i = 1; i <= 14; i++) {
        g.strokeStyle = css(colour, (1 - i / 15) * 0.4 * (0.3 + 0.7 * on));
        g.lineWidth = unit * 0.016 * (1 - i / 17);
        g.beginPath();
        g.arc(0, 0, r, angle - (tail * i) / 14, angle - (tail * (i - 1)) / 14);
        g.stroke();
      }
      const [x, y] = [Math.cos(angle) * r, Math.sin(angle) * r];
      const wide = unit * (0.07 + 0.06 * on + 0.08 * level);
      const halo = g.createRadialGradient(x, y, 0, x, y, wide);
      halo.addColorStop(0, css(colour, (0.35 + 0.55 * on) * Math.min(1, 0.4 + glow * 0.6)));
      halo.addColorStop(1, css(colour, 0));
      g.fillStyle = halo;
      g.fillRect(x - wide, y - wide, wide * 2, wide * 2);
      g.beginPath();
      g.arc(x, y, unit * (0.017 + 0.012 * on), 0, full);
      g.fillStyle = css(mixed(colour, white, 0.8), filled);
      g.fill();
      g.strokeStyle = css(mixed(colour, white, 0.5), 0.4 + 0.5 * on);
      g.lineWidth = Math.max(1, unit * 0.005);
      g.stroke();
    };
    one(this.angle, me, this.mine.presence, now.mine.level, this.open);
    one(this.angle + Math.PI, them, this.theirs.presence, now.theirs.level, 1);
  }

  private throwSparks(g: CanvasRenderingContext2D, unit: number, orb: number, dt: number, level: number, colour: Rgb, amount: number): void {
    const rise = level - this.last;
    this.last = level;
    if (amount > 0 && rise > 0.03 && this.sparks.length < 90)
      for (let i = Math.round(rise * 34 * amount); i > 0; i--) {
        const life = 0.5 + Math.random() * 0.9;
        this.sparks.push({ a: Math.random() * full, r: orb + unit * (0.12 + Math.random() * 0.2), speed: unit * (0.25 + Math.random() * 0.55), left: life, life, colour: mixed(colour, white, Math.random() * 0.6) });
      }
    this.sparks = this.sparks.filter((s) => (s.left -= dt) > 0);
    for (const s of this.sparks) {
      s.r += s.speed * dt;
      s.speed *= Math.exp(-dt * 1.6);
      s.a += dt * 0.25;
      g.fillStyle = css(s.colour, (s.left / s.life) * 0.85);
      g.beginPath();
      g.arc(Math.cos(s.a) * s.r, Math.sin(s.a) * s.r, unit * (0.003 + 0.006 * (s.left / s.life)), 0, full);
      g.fill();
    }
  }
}
