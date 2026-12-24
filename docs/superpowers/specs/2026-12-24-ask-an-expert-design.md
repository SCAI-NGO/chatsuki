# Ask an expert

- **Date:** 2026-12-24
- **Status:** Built with this design
- **Asked for by:** Chris ("Ask an Expert" from Chatsundere, 2026-12-24)
- **Decision:** [ADR 0031](../../adr/0031-an-expert-gets-only-the-question.md)

## 1. What it is

A small model is often the right one to talk to: private, quick, on one's own hardware. It isn't the best at hard mathematics or code. With an expert, a persona hands a single question to a stronger model that the user chose once, and works the answer into its own reply, in its own voice.

## 2. What came over from Chatsundere

- One expert for everybody, chosen in the settings.
- It gets the question and nothing else (ADR 0031).
- It thinks as long as its model can.
- Off until allowed, per persona and per chat.
- It may search the web itself if the user wants that. Off by default. Eight rounds at most, then it has to answer.
- While it works the chat says what it does: thinks, answers, searches.

## 3. How it is built here

- **The expert** is a record of the `settings` collection, `expert`: a model and whether it may search. It syncs. A model whose server was disconnected counts as none.
- **The tool** `ask_expert` is a `Toolbox` like the others (`web/src/tools/expert/toolbox.ts`). The grant is "expert" in the lists `persona.tools` and `chat.tools`, beside "web".
- **Settings, Tools** has a block: the model, the state of its check, the web, and who may ask. The persona's page and the chat's details have the switch. "What the model is told" shows what the persona is told about it.
- **The step** shows whom it asked. Unfolded: the question word for word, what the expert looked up, and its answer as Markdown. Steps imported from Chatsundere look the same.
- **The web for the expert** uses the service that searches for the personas and the same rule for pages ([ADR 0027](../../adr/0027-pages-a-model-opens-stand-in-the-chat.md)): only addresses that stand in the persona's chat or that the expert's own search found. An address that merely stands in the question isn't enough, since the persona's model wrote it.
- **The adults-only rule** is the end of the expert's instructions too.

## 4. Claude's calls, open to change

- No question before each use, unlike with an MCP server: the user chose the model, and only the question goes there. Each one can be read in the answer.
- The expert is a model, not another persona. A persona could bring along its instructions and memories, which belong to its own chats.
- No choice of how long the expert thinks: always the most.
- A model nobody has checked is asked all the same, without the web and with the thinking it does by itself. Its check is offered beside the choice.
- An answer longer than the persona's model has room for is cut off, and the persona is told so. The expert knows the limit beforehand.

## 5. Manual verification

1. Settings, Models: connect a second, stronger model. Settings, Tools, "Ask an expert": choose it. *Pass:* its name stands on the button, and its check runs or is offered.
2. Allow it for a persona on a small model. Ask that persona something hard, such as "Is every finite division ring commutative, and why?" and tell it to ask the expert. *Pass:* the chat says that the expert is thinking, then "Asked the expert …" appears, then the persona answers in its own voice.
3. Unfold the step. *Pass:* the question holds nothing about you or your chat.
4. Turn on the web for the expert and ask for something recent. *Pass:* the step lists the searches and pages.
5. Press stop while the expert thinks. *Pass:* it ends at once.
