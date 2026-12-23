# Hands-free ("car mode"): design

- **Date:** 23 December 2026
- **Asked for by:** Chris: a mode for the car in which nobody has to press or look. The spectrum is in the lines around an orb, the orb is the loudness meter, the microphone shows as well, and talking over the persona can be switched off. Built ahead of being judged; Chris tests it with sound on 24 December.
- **Idea of the look:** Ann, in her fork of Chatsundere. The drawing here is new.
- **Decision record:** [0019](../../adr/0019-the-words-decide-when-a-turn-ends.md)
- **Builds on:** the microphone, the speech services and the reading aloud of [TEAL and voice](2026-12-23-teal-and-voice-design.md). It has turns of its own, not live voice's.

## 1. What there is

One dark screen, `/chats/<id>/car`, reached from the chat. It shows the persona's name, the orb, one word on what is happening, and three buttons: settings, pause, leave.

- **A tap anywhere gives the word to the other one.** While the persona thinks or speaks, it is the user's turn; while the user speaks, the turn ends at once; after a fault it tries again. One rule, and nothing to aim at.
- **Signs to hear** in place of a look: heard you, your turn, still thinking (every 3.5 s), something is wrong.
- **The chat is the same.** What was said stands there as messages.

## 2. The picture

| What | Shows |
|---|---|
| Orb | The loudness of whoever speaks: up in 0.03 s, down in 0.3 s. A fine ring stays at the peak |
| Ribbons | The spectrum. Each line shows it a moment later than the one inside it, so a syllable runs outward. The user's ribbon in teal, the persona's in its own colour; the larger one has the word |
| Two circling points | The user and the persona. The user's is hollow while the microphone is closed |
| Arc around the orb | What is left of the pause that ends the turn |

Colours come from the personas' colours, made stronger. The screen is dark in every scheme: light needs a dark ground, and at night it mustn't dazzle. With "less motion" set in the system nothing moves by itself.

Everything about taste is a number in `web/src/car/tuning.ts`. The demo has a slider for each and copies them in that shape.

## 3. Turns

1. The microphone hands over a piece after every breath (0.6 s). It is transcribed at once, so the end of a turn costs no waiting for it. Where the service can write along ([ADR 0018](../../adr/0018-words-while-somebody-speaks.md)), its words are there almost as soon as the piece ends; if none come, the recording is sent.
2. The words say how long the pause may be: the user's setting (1.7 s) times 0.6 after a finished sentence, times 2.2 after "and", "um" or a comma. Lists of words for all twelve languages, no second model.
3. **A mistake costs nothing.** The microphone stays open while the reply is thought out. Whoever goes on talking takes the turn back: the reply is dropped, and the question asked anew with everything in it, as another version of the same message. A cough changes nothing, because only words count.
4. While the persona speaks the microphone is closed. That can be changed.

**Talking over the persona**, where it is allowed: after 0.45 s of voice it falls silent in its place and goes on if that was nothing, a nod ("mhm", "okay") or its own words out of the loudspeaker. After its own words came back twice, talking over is off until the mode is left, and the screen says so.

**Faults:** a transcription is tried twice, then its sound is kept for a tap. Nothing said is lost to a tunnel.

## 4. Screen and lock

The screen stays on while the mode runs, and for ten minutes of silence. A turn counts as use for the app lock, so it doesn't close in the middle of a drive.

## 5. My calls, not confirmed by Chris

- It is called "Hands-free", as it serves in a kitchen as well.
- A tap anywhere is the only gesture.
- No text of what was said on the screen: it would be something to read while driving.
- Settings stay on the device and sit in the mode itself.
- Ten minutes until the screen may sleep.

## 6. What it costs

Speech services are paid by the length of the sound: pieces cost the same as one recording. A turn that was taken too early costs one reply that nobody hears.

## 7. Checks

Automatic: the turns with every case above, the ends of sentences in twelve languages, the meters, the settings, and the screen in a real browser.

By hand, as only a real car shows it:

1. A long drive with the phone in its holder: the screen stays on, and nothing has to be touched.
2. Over Bluetooth: an open microphone can switch the car to telephone quality. Does the voice come back clearly each time, and is its first word complete?
3. Talking over, on, with the car's loudspeakers: does the persona interrupt itself?
4. Motorway noise and open windows: does it hear the end of a sentence?
5. iPhone and Firefox: not tested at all.
