# The click demo's interface in the app: design

- **Date:** 2026-12-23
- **Version:** 0.1.0
- **Status:** Implemented in the pull request that brings this file
- **Asked for by:** Chris: bring the interface of the click demo into the real app. The limits of the foundation still hold: no inference, no Eidolon, no curation, voice and pictures later, nothing that leads into a dead end.

## 1. What is taken over now

The foundation already has the demo's look: colours, manga panels, a persona's page, the empty places. Compared picture by picture, these parts were missing and work with what exists:

- **Search**, as a fourth place on a phone and as a palette on a wide window.
- **The demo's navigation** on a phone.
- **The first run**, with the people who come with Chatsuki.
- **A sample of a persona's words** in Settings › Appearance that looks like the message it will be.

Everything else in the demo shows a chat, a note or a connection. §6 lists what each part waits for. None of it is in the app as a picture of itself: a chat page nobody answers on would look broken, and a stored chat would fix a format that is still being designed (timestamped paragraphs).

## 2. Search

One list for the place `/search` and for the palette (Ctrl+P or ⌘P, as in Kumbu², or "Search" in the sidebar).

- It finds **personas** by name, by what they are for and in their instructions, there with the passage; the **settings**; and **commands**: new persona, hide or show private things, lock now.
- Every word typed has to occur, in any order. Capitals and accents don't count.
- Names come before descriptions, and those before instructions.
- With nothing typed it lists everybody and all commands, so that it also serves to switch.
- Hidden personas aren't found. Nothing typed is stored or put into the address, which browsers keep in their history.
- Arrow keys, Enter and Escape work; the list is a combobox to screen readers.

Chats and notes will be further groups in the same list, and "Related, in other words" comes with the embedding engine once there is something large enough to search.

## 3. Navigation on a phone

- The bar at the bottom shows on the four places only (Chats, Personas, Vaults, Search). A page inside one has the arrow back and the whole height.
- Settings are the icon at the top right of each place, as in the demo.
- The arrow goes back to where one came from, for example to the search, and to the place above where there is no such page.

## 4. First run

While nobody is there and nobody has said so before, the app shows one page: for adults only, "I'm 18 or over", or "I already use Chatsuki" with the way to a backup. The answer is a sealed record of its own (`settings`, id `adult`), so that it goes with the data. It is a statement, not a check, and is not claimed to be more.

The demo's second step (connect a model) comes with the models. The third is the empty gallery, which now offers **six ready-made personas**: Akane and Ren for company, Mirei, Viktor, Ilse and Juno for expertise.

- A tap fills in a new persona; nothing is stored before "Create". Everything can be changed first, which also shows what a persona is made of.
- They are offered on the page for a new persona too, for as long as nothing has been typed there.
- After that they are personas like any other. No link to the original is kept, so an update never changes somebody's persona.
- All are clearly adults, 36 to 64, and none is an adult persona in the sense of the switch.
- Their description is in the interface's language when they are made; the instructions are English, as the other texts for the model, and say to answer in the user's language.

The portraits are the demo's, made with an image generator (THIRD-PARTY-NOTICES.md).

## 5. Checks

Unit and component tests for finding, the palette, the first run and the ready-made personas; in the browser, both on a desktop and a phone, the way from the first page to a ready-made persona and the search.

By hand, on a phone and on a desktop:

1. Open Chatsuki with empty browser data. You see the page for adults. Go on, tap Ilse, press "Create Ilse". Her page shows with portrait and instructions.
2. Search for a word that occurs only in her instructions. She is found, with the passage. Tap it, then the arrow: you are back at the search.
3. On a desktop press Ctrl+P, type "priv", press Enter. Private things are hidden or shown. No print window opens.
4. On a phone open Settings with the icon at the top right, go into Appearance and back twice. You are where you started.

## 6. What waits, and for what

| In the demo | Waits for |
|---|---|
| Chats, composer, message, chat details, incognito, long chats, asking a second persona, the persona page's "Chats" tab, the chat button in the gallery | Inference, and the format of a chat (timestamped paragraphs in Eidolon) |
| Model choice, context moon, thinking levels, models that check themselves | Inference and curation |
| Vaults, notes, map, history, conflicts, a persona's memory, which vaults it may use | Eidolon |
| Searching messages and notes, "Related", earlier chats | Both of the above; the embedding engine is ready |
| Sync, adding a device, Cloudflare, offline state | The sync core, Hestia |
| Drawing a portrait, styles | Image models and the check of request and result |
| Voice, reading aloud, live talk; connections | Voice; MCP |

## 7. My calls

Chris hasn't decided these; each is easy to change: the six personas ship with the app; the first page asks for the age; "New persona" stays the main button of the sidebar until there are chats.
