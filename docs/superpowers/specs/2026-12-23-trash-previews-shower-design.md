# Trash, previews and the emoji shower

Three things Chatsundere has and Chatsuki lacked, and one switch that promised too much. Asked for by the maintainer on 2026-12-23; the choices marked "Claude's call" were made without asking and are easy to change.

## 1. Trash

**What a person gets.** A deleted persona, vault, note or chat lies in Settings, Trash, for 30 days, as in Chatsundere. It can be brought back or deleted for good there. The confirming question stays, and says where to find the thing again.

**How.** A field `deletedAt` in the four kinds of record. Putting something into the trash is a change like any other, so it syncs, merges with what was changed elsewhere, and can be taken back on another device. The stores of what is in use hold only what isn't in the trash; `state/trash.ts` holds the rest. No list, search or tool has to know about the trash.

- **A persona** takes its chats and its memory along, and **a vault** its notes: only the one record changes, and what belongs to it is out of sight without it. Bringing it back brings everything back. A chat that was in the trash before stays there.
- **An answer that is being written** ends, and what has come is kept.
- **A name that is taken** by the time a vault or note comes back gets a number.
- **While private things are hidden**, the trash doesn't list them.

**After 30 days** a device deletes for good, which every other device then follows. "Deleted for good" wins over any change, so a device mustn't do it on old knowledge: one that was off for two months could still see in its trash what was brought back elsewhere long ago. A connected device therefore empties the trash only right after a successful sync, one without a connection when the app opens, both again every six hours ([ADR 0021](../../adr/0021-deleting-is-a-change-until-30-days-are-over.md)).

**Known limits.** What is brought back on a device without a network, and synced only after the 30 days are over, is gone. A backup older than 30 days brings its trash back only until the app has opened.

**Claude's calls:** the trash is a section of the settings, not a place in the navigation; no "Empty the trash" button; the confirming question stays although there is a way back.

## 2. Memory switch

"Remembers things" was on by default and did nothing. It now stands under "Later" on the persona's page. The record keeps its two fields, so nothing anybody typed is lost.

## 3. Previews for HTML and Mermaid

**What a person gets.** An HTML block has a button "Preview" and runs only after that tap, in the place of its code. A Mermaid block is drawn as a diagram when it is complete; a button shows the code. An SVG block is shown as a picture after a tap.

**The danger.** A model wrote it, perhaps led by a web page or a note it read. It mustn't read anything of Chatsuki's, send anything anywhere, or take the page elsewhere.

**How.** The app's own policy stays as strict as it is; it only learns `frame-src 'self'`. One file, `preview.html`, comes from the same server with a policy of its own: sandboxed without an origin, inline scripts and styles allowed, no request to anywhere. The app hands it the text by `postMessage` ([ADR 0022](../../adr/0022-previews-run-in-a-sandboxed-page-of-their-own.md)).

- **Mermaid** needs inline styles, which the app forbids. It runs in the same sandboxed page, off screen, and the app gets a picture back that it shows with `<img>`, where no script runs.
- **Leaving:** the frame may only show pages of Chatsuki's own server, so a link or a script in it can't carry data out in an address.

**Claude's calls:** HTML only after a tap, diagrams by themselves; a fixed height with scrolling; no full screen and no "open in a tab" in the first version.

## 4. Emoji shower

**What a person gets.** Once in a while a persona lets emojis fall over the screen: `[sfx:emoji-shower 🔥🦊💖]`, one to five of them, from Chatsundere, with its instructions to the model. In the text the emojis stand where the tag was.

- It falls once, when the answer comes and its chat is on the screen, and again when that place is read aloud. With "read every answer aloud" it falls when it is spoken only.
- Each emoji has its own size, turn, drift and time. Who asked the system for less motion sees a few that fade in and out.
- A switch under Appearance turns it off on this device. Then the model isn't told about it either.
- Search, titles, copies and saved chats have the emojis; speech has nothing.

**Claude's calls:** the switch is per device and on; nothing falls in the hands-free mode.

## 5. To try by hand

1. Delete a persona with chats, a vault and a note; bring each back. With two devices: delete on one, bring back on the other.
2. Ask for a small HTML page with a button, and for a page that loads a picture from the web: the button works, the picture stays away.
3. Ask for a flow chart in Mermaid, in a light and a dark scheme.
4. Ask a companion for a celebration; then with read-aloud, and with less motion set in the system.
5. All of it in Firefox and Safari and on a phone: tested so far is Chromium only.
