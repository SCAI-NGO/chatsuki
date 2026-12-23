# TEAL and voice: design

What Chatsundere does with voice comes over: TEAL, reading aloud, dictation, live voice. Chris asked for it on 2026-12-23. The hands-off "car mode" has a thread and a design of its own; §5 says what it finds here.

## 1. TEAL

TEAL is the closed vocabulary with which a persona says how it says something: `[laugh]`, `[sarcastic]`, `<whisper>…</whisper>` ([ADR 0015](../../adr/0015-teal-in-every-chat.md)).

- **One language, several translations.** The message keeps what the model wrote. The page shows emojis and styles, the clipboard and the search get the same as text, a voice gets the tags it can speak and none of the others, a title gets none.
- **Vocabulary, prompt and rendering are Chatsundere's**, word for word. The prompt's hash is in a test, as for the persona's texts.
- It stands after the user's own instructions and before the roleplay's rules, in every chat, as there. No switch: Chatsundere has none either.
- While an answer comes, a tag that has only half arrived is held back.
- Code is left alone, and so is every bracket that isn't in the vocabulary.

| Where | What |
|---|---|
| `packages/voice/src/teal.ts` | The vocabulary, its prompt, `stripTeal` |
| `web/src/teal/renderMap.ts` | How each tag looks; one line to change one |
| `web/src/teal/Said.tsx` | A persona's text, as every place shows it |

Not taken over: `[sfx:…]`, the screen effects. They are no part of TEAL.

## 2. Services

All curated by hand, with what each can speak of TEAL. The browser asks them itself, as it asks model servers (ADR 0013); all four let web pages in.

| Service | Reads aloud | Listens |
|---|---|---|
| xAI | Grok (sounds and ways of speaking) | Grok |
| ElevenLabs | Eleven v4, v4 Turbo (moods as well) | Scribe v2, and Scribe v2 Realtime while somebody speaks |
| Mistral | – | Voxtral, in the EU |
| nano-gpt | Grok, Eleven v4, v4 Turbo | Grok |

- One key per service. A service that is already connected as a model server needs no second one.
- Without a choice the first that has a key is taken, in Chatsundere's order: Grok first for reading, Voxtral first for listening, because it is in the EU.
- Voices that describe themselves as a child's are left out, and the list says how many, as in Chatsundere.
- There is one **usual voice** for everybody, and connecting the first service that speaks chooses its first voice, so that something is heard at once. A persona without a voice of its own speaks with it.
- A persona has a voice, and a second one for the narration in roleplay. A voice the chosen service doesn't have asks for another one.

## 3. Reading aloud and dictation

- **Reading** goes paragraph by paragraph or sentence by sentence; the next piece is fetched while one is spoken. A reply can be read while it is still being written. Code, links' addresses and emojis aren't read.
- **What was spoken is kept in memory only**, up to a limit. Stored speech would be another copy of the chat.
- **The microphone** is on only while the button says so. Its sound goes to the chosen service and nowhere else.
- **Finding out whether somebody speaks** happens on the device (Silero, the model Chatsundere uses, with its tuned levels), in a worker with a policy of its own, like the passphrase's: it may compile WebAssembly, and it reaches only Chatsuki's own files. In Chatsundere the model came from a CDN.
- **Recordings are WAV**, 16 kHz, in every browser alike. Chatsundere sent Opus where it could: a tenth of the size, but with a recorder per browser and the beginning of the first syllable missing. A sentence of five seconds is 160 kB.

## 4. Live voice

A conversation without keys: listen, write down, think, speak, listen. Chatsundere's rules stay: the microphone is closed while the persona speaks, one tap interrupts, Hold keeps everything as it is, a failure never throws anybody out.

- The button to talk stands where Send does while the field is empty, and below the chat a bar says whose turn it is, with Hold, Interrupt and End.
- Interrupting by speaking is an option that is off. If it is on, the persona falls silent at the first sound and goes on if that was no speech.
- After five minutes in which nobody says anything the conversation holds itself, and the microphone is off.
- Which sentence is being spoken isn't marked in the text.

### Words while somebody speaks

ElevenLabs can write along (Scribe v2 Realtime), as in Kumbu²'s dictation. Whoever chooses Scribe gets it for dictation and for talking, without a setting of its own.

- The browser has the key, so it gets the token for one connection itself. The key is never part of an address.
- The detector on the device still decides what is speech, when it begins and when a turn ends; the service is told where a piece ends. So the pause and "where you are" mean the same with every service, and silence isn't sent.
- A piece is sent once it is clear that it is speech, half a second after its beginning and with its beginning. A cough goes nowhere.
- One connection lasts as long as the microphone is on. The service hangs up after a quarter of a minute without speech; the next piece connects again.
- **The recording stays the safety net.** If no words come within six seconds, if the connection breaks, or if somebody speaks for longer than 34 seconds in one go (the service would cut it up at 36), the recording is sent as with any other service. Nobody has to say anything twice.
- The words so far stand in the bar above the field, not in the field: they still change.

## 5. For other ways to talk

Turns are one part (`web/src/voice/live.ts`), sound another. Whoever builds another way to talk finds:

- the output with its analyser, and the microphone with one, for spectrum and level;
- the length of the pause that ends a turn, which can change at any time;
- the words while somebody speaks (`wordStream`, `onWords`), and what was said in the end from either way (`wordsOf`);
- interrupting by speaking, as an option that is off.

## 6. My calls, not confirmed by Chris

- WAV in place of Opus (§3).
- No cache of speech on the disk (§3).
- One key serves models and voice of the same service (§2).
- Mistral isn't offered for reading, as in Chatsundere since 2026-06-12.

- The first voice is chosen by itself (§2), the button takes the place of Send, five minutes of silence hold the conversation (§4).

## 7. Not tested

No key of any service was used: the requests are Chatsundere's, tried there, and here they are tested against a made-up service. The speech detector was tried in Chromium with a recording in place of a microphone. xAI's guides now name `api.grok.com`; Chatsuki asks `api.x.ai`, as Chatsundere does. ElevenLabs has a newer `scribe_v3`. Firefox, Safari, a real phone and a real microphone are untested.
