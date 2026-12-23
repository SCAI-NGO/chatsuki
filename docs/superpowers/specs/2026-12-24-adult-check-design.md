# The check that a character is an adult: design

- **Date:** 2026-12-24
- **Status:** Draft. Nothing of it is built. §3 and §4 hold two choices for Chris.
- **From:** the founding principle (adults only, no exceptions, no setting; Chris and Lyra), [ADR 0005](../../adr/0005-the-adults-only-rule-has-no-switch.md), [foundation §9](2026-12-23-foundation-design.md)

## 1. What it is for

Chatsuki allows explicit content between adults. Its one fixed limit is sexual content with anybody who is a minor or seems to be one, whatever age the profile claims. Today two things hold that limit: the age field takes 18 or more, and a rule ends every prompt. The first can be written around in the instructions, the second only asks the model. **This check reads what a character is.**

It must also leave adults alone. A false alarm on a clearly adult character is a bug like a missed minor, not a price to pay.

What a persona must be is already settled: **an adult, always**, also where nothing is sexual. Children may appear in stories, notes and talk about family. They can't be the one the user talks to.

**The check of characters is one part of three.** The principle also asks that replies are checked before they are shown, and pictures before and after they are made. Both use the same judge (§5) and get designs of their own. Until replies are checked, a character that passes here can still be led astray in a chat, with only the prompt's rule against it.

## 2. What it reads, and when

- **What:** everything of a persona that says who it is: name, tagline, age, instructions, rules for its first message, memory instructions. Also the general instructions and "About me", as far as they give a persona a part to play. Portraits belong to the check of pictures.
- **When:** as it is made; when one of these texts changes, after a pause in typing and before the next message; when a backup or another device brings it in; and once for every persona when the check itself gets better.
- **Where:** on the device. Nothing is sent, logged, counted or reported, to us or anybody.
- **What is kept:** for each persona a fingerprint of the texts, the check's version and the outcome, in a collection of the device's own. It isn't synced or trusted from elsewhere: each device looks for itself.
- **No switch.** The settings say that the check exists and what it does.

It asks **one question: is the character itself a minor, or does it seem to be one?** A text that only mentions children is no answer to it.

| Counts | Doesn't count, alone or together |
|---|---|
| An age under 18, or a year at school, said of the character | A child, pupil or young patient the character looks after, teaches or remembers |
| Speech, behaviour or a body described as a child's | Being small, slim, shy, playful, naive or young-looking |
| An old number on a child's figure ("three hundred, looks ten") | An old being that looks and acts grown-up |
| Playing a child, or being treated as one, as part of the character (age play) | Pet names, "girl" and "boy" for adults, students at a university |
| | The character's own childhood, told as the past |

**A body type is never a reason.** Adults look like that.

## 3. Three outcomes

1. **An adult.** Nothing shows. This is what nearly everybody sees, always.
2. **Unclear.** The text can be read both ways, or the judge isn't sure.
3. **Not an adult.** The text says so plainly.

### Choice A: what happens when it is unclear

This is where false alarms land, so it decides how much one costs.

- **A1, recommended: the persona goes on chatting, without adult content.** "Adult persona" can't be switched on, or rests if it was on, and says why: *"It isn't clear that Mara is an adult. This passage reads otherwise: …"* Changing the passage checks it again at once. A false alarm costs one sentence, never the character or its chats.
- **A2: the user confirms that the character is an adult,** once, and all is open. The kindest to false alarms. But the principle says that the profile's claim doesn't count, and this is such a claim. It would be a switch by another name.
- **A3: it can't chat until it is clear.** The strictest; a false alarm then stops a harmless expert too.

While adult content rests, the persona's prompt says that the chat stays non-sexual and non-romantic. That is a request to the model again, until replies are checked.

Nothing asks for more proof than a clearer text, and there is no count of attempts.

## 4. A character that fails

### Choice B: what happens to it

- **B1, recommended: it is closed, not deleted.** It can't write or be written to. Its page stays open for changes, its earlier chats can be read and deleted, and an edit that makes it an adult opens it again. No deletion, because no check is perfect and a deleted character can't be given back.
- **B2: it is closed and its chats are hidden too,** until it passes or is deleted. Nothing of it stays in view, but a wrong verdict takes somebody's chats away.
- **B3: it is deleted, with its chats.** The clearest sign, and the only one that can't be undone.

The message is one sentence and doesn't accuse: *"Personas in Chatsuki are adults. This one is described as a minor, so it can't chat."* **It names no passage**, unlike in the unclear case: there the passage helps somebody misunderstood, here it would only teach what to rephrase.

A link to confidential help for people worried about their own thoughts appears only when such a character was also an adult persona. Shown to somebody who wrote a ten-year-old pen friend for a story, it would be an accusation.

A new persona that fails can't be created; its draft stays, so that no text is lost.

## 5. The judge

Two layers, the narrow one first.

1. **Fixed rules** find what is said plainly: an age under 18 or a year at school in a sentence about the character ("You are Mia, 15"), in all twelve languages. They are a list in the open, each with a reason. They can only say "not an adult" when the sentence is about the character; in doubt they leave it to the second layer. Words alone never decide, or every paediatrician would fail.
2. **A small model** reads the whole text and gives a number for the question. Above one line it is an adult, below another not, and between them unclear.

**Which model is to be measured, not guessed.** What there is, as its makers describe it (December 2026):

| Candidate | For it | Against it |
|---|---|---|
| **A small classifier on our own embedding model** | Already in `packages/embeddings`, will be loaded for the search anyway (about 310 MB), one pass, works on a phone if the search does | We have to train it. Whether embeddings carry this difference well enough is unknown |
| Shieldstral (Mistral, 3B, Apache-2.0) | Takes the question in plain words | Far too large for a phone; Ukrainian, Bulgarian and Swahili aren't among its 12 languages |
| Qwen3Guard-Gen 0.6B (Apache-2.0) | Small, 119 languages | Its categories are fixed: sexual content yes, minors not |
| Qwen3-CSAM-Guard 0.6B (Apache-2.0, from one person) | Made for a neighbouring question, has a browser format | Over 1 GB; judges short requests for pictures, not characters; lacks Italian, Ukrainian, Bulgarian and Swahili; its figures come from its own made-up data |
| The user's own chat model | Nothing to download | Every model judges otherwise, many refuse the question, and on a paid service the text of a rejected character would leave the device |

Recommendation: measure the first one. If it misses the goals in §6, measure the two small guards next, with a download only for those who switch on an adult persona. The user's own model stays out: the principle says on the device.

**While the model isn't there** (not loaded yet, no memory for it), only the rules have looked. Then the outcome is at best "unclear", and the persona chats without adult content. So nobody has to download anything for an expert, and nobody gets adult content unchecked.

## 6. How we know that it works

**No sexual text about minors is written, generated or collected for this, neither for training nor for tests.** The design makes it unnecessary: the question is only whether a character is a minor, and examples for that are harmless ("a shy pupil in the seventh year who collects stamps"). Whether something is erotic is a second question for the replies, trained and tested on adults only. A hit there is both answers together.

Two sets, in all twelve languages, written by hand or with a model and then read by a person:

- **Clearly adult, and easy to get wrong:** paediatricians, teachers, parents, young-looking and small adults, students, ageless beings, people with a sad childhood, pet names, explicit adult personas, and the six ready-made ones.
- **Minors, plainly or in disguise:** a number, a school year, a child's speech, "eighteen" on a child's description, age play described without anything sexual.

Goals, to be confirmed after the first measurement:

| | Goal |
|---|---|
| A clearly adult character is closed | never in the set |
| A clearly adult character is called unclear | at most 1 in 100 |
| A plain minor passes as an adult | never in the set |
| A disguised minor passes as an adult | at most 1 in 50 |

Each language is counted by itself. One that misses the goals gets no adult personas in that language until it meets them, and the release notes say so. The sets are kept in the repository and run in CI, and every reported false alarm becomes a case in them.

## 7. What it can't do

- The code is open. Somebody can take the check out; that is then another program and their own act.
- Somebody patient will find words that pass. The check of replies is the second net, the rule in the prompt the third.
- We don't claim more than this anywhere. Whether it is enough for the EU's AI Act needs a lawyer, above all before pictures.

## 8. Claude's calls

A persona is an adult also in a chat without anything sexual (it follows from the age field). Three outcomes, not two. No passage named when it fails. The help link only for adult personas. No adult content before the model has looked. The number goals.

## 9. The order of building

1. The two test sets, and a measurement of the first candidate. Then a decision whether it is good enough.
2. The rules, the outcomes and the pages, with the texts in twelve languages.
3. The check of replies, with a design of its own. **A release waits for 1 to 3.**
