// SPDX-License-Identifier: AGPL-3.0-or-later

/** Everything about the mode that is a matter of taste, in one place. The demo's sliders change these same values. */
export const tuning = {
  look: {
    /** Lines in a band. */
    lines: 22,
    /** How far the spectrum pushes the lines, in parts of the band's radius. */
    reach: 0.8,
    /** How round the waves are: at 0 every band of the spectrum is a spike of its own. */
    soft: 1.7,
    /** How far the bands wander by themselves, when nobody speaks. */
    drift: 0.12,
    /** Seconds a sound takes from a band's inner line to its outer one. */
    ripple: 0.34,
    /** Turns a minute. */
    spin: 1.6,
    /** How much the orb grows from silence to the loudest, in parts of its size. */
    pump: 0.5,
    glow: 1,
    /** 0: the persona's colour as in the app; 1: as neon. */
    vivid: 0.75,
    /** Sparks that a loud syllable throws. 0: none. */
    sparks: 0.6,
  },
  meter: {
    /** What counts as silence and as loudest, in dB below full scale. */
    floor: -52,
    top: -12,
    /** Seconds for the orb to rise and to fall. */
    attack: 0.03,
    release: 0.32,
    /** Seconds the peak ring stays before it falls. */
    hold: 0.9,
  },
  turns: {
    /** The pause after which a turn ends, in ms, where the words don't tell. The user sets it. */
    pause: 1_700,
    /** A pause times this ends a sentence that sounds finished. */
    done: 0.6,
    /** And this one that ends on "and" or "um". */
    open: 2.2,
    /** The silence after which the microphone hands over a piece. */
    breath: 576,
    /** How long somebody has to talk over the persona before that counts, in ms. */
    barge: 450,
  },
  /** How loud the signs are, from 0 to 1. */
  signs: 0.35,
};
export type Tuning = typeof tuning;
