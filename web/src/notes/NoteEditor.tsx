// SPDX-License-Identifier: AGPL-3.0-or-later
import { defaultKeymap, history, historyKeymap, isolateHistory, redo, undo } from "@codemirror/commands";
import { deleteMarkupBackward, insertNewlineContinueMarkupCommand, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { Bold, Code, Heading, Italic, List, ListOrdered, ListTodo, type LucideIcon, Quote, Redo2, SquareCode, Strikethrough, Undo2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { type Edit, formatState, setHeading, toggleBlock, toggleCodeBlock, toggleInline } from "./format";
import { moveLines } from "./moveLines";

// Kumbu²'s editor (web/src/note/CodeMirrorSource.tsx there) without what only Kumbu² has: completions, block editors,
// comments, the find bar.

const theme = EditorView.theme({
  "&": { height: "100%", backgroundColor: "transparent", color: "var(--ink)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--reading)", lineHeight: "1.65", overscrollBehavior: "contain" },
  // A column in the middle, and room below to write on.
  ".cm-content": { caretColor: "var(--spot)", padding: "1rem max(1rem, calc(50% - 21rem)) 40vh" },
  ".cm-line": { padding: "0" },
  ".cm-placeholder": { color: "var(--ink3)" },
});

// Markdown's own signs recede; what they mark keeps the text's colour, so that every scheme stays readable.
const markdownStyle = HighlightStyle.define([
  { tag: tags.heading, fontWeight: "700" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: [tags.link, tags.url], color: "var(--spot)" },
  { tag: tags.monospace, fontFamily: "ui-monospace, monospace", fontSize: "0.92em" },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.meta], color: "var(--ink3)" },
]);

type Change = (value: string, start: number, end: number) => Edit | null;

/** Applies a change as one step of the undo. */
function apply(view: EditorView, change: Change): boolean {
  const { from, to, anchor, head } = view.state.selection.main;
  const edit = change(view.state.doc.toString(), from, to);
  if (!edit) return true;
  const [start, end] = head < anchor ? [edit.selEnd, edit.selStart] : [edit.selStart, edit.selEnd];
  view.dispatch({
    changes: { from: edit.start, to: edit.end, insert: edit.text },
    selection: EditorSelection.single(start, end),
    scrollIntoView: true,
    userEvent: "input",
    annotations: isolateHistory.of("full"),
  });
  return true;
}

type Format = ReturnType<typeof formatState>;
interface Tool {
  name: "heading" | "bold" | "italic" | "strike" | "bullet" | "numbered" | "task" | "quote" | "code" | "codeBlock";
  Icon: LucideIcon;
  change: Change;
  on: (f: Format) => boolean;
  key?: string;
}
const tools: Tool[] = [
  // Text, then the three sizes in turn.
  { name: "heading", Icon: Heading, change: (v, s, e) => setHeading(v, s, e, (formatState(v, s, e).heading + 1) % 4), on: (f) => f.heading > 0 },
  { name: "bold", Icon: Bold, change: (v, s, e) => toggleInline(v, s, e, "bold"), on: (f) => f.inline.has("bold"), key: "Mod-b" },
  { name: "italic", Icon: Italic, change: (v, s, e) => toggleInline(v, s, e, "italic"), on: (f) => f.inline.has("italic"), key: "Mod-i" },
  { name: "strike", Icon: Strikethrough, change: (v, s, e) => toggleInline(v, s, e, "strike"), on: (f) => f.inline.has("strike") },
  { name: "bullet", Icon: List, change: (v, s, e) => toggleBlock(v, s, e, "bullet"), on: (f) => f.block === "bullet" },
  { name: "numbered", Icon: ListOrdered, change: (v, s, e) => toggleBlock(v, s, e, "numbered"), on: (f) => f.block === "numbered" },
  { name: "task", Icon: ListTodo, change: (v, s, e) => toggleBlock(v, s, e, "task"), on: (f) => f.block === "task" },
  { name: "quote", Icon: Quote, change: (v, s, e) => toggleBlock(v, s, e, "quote"), on: (f) => f.quote },
  { name: "code", Icon: Code, change: (v, s, e) => toggleInline(v, s, e, "code"), on: (f) => f.inline.has("code") },
  { name: "codeBlock", Icon: SquareCode, change: toggleCodeBlock, on: (f) => f.codeBlock },
];

const appKeys = new Set(tools.flatMap((t) => t.key ?? []));
const keys = [
  ...tools.flatMap(({ key, change }) => (key ? [{ key, run: (view: EditorView) => apply(view, change) }] : [])),
  { key: "Alt-ArrowUp", run: (view: EditorView) => apply(view, (v, s, e) => moveLines(v, s, e, -1)) },
  { key: "Alt-ArrowDown", run: (view: EditorView) => apply(view, (v, s, e) => moveLines(v, s, e, 1)) },
  // Enter on an empty item ends the list, as in Obsidian.
  { key: "Enter", run: insertNewlineContinueMarkupCommand({ nonTightLists: false }) },
  { key: "Backspace", run: deleteMarkupBackward },
  ...historyKeymap,
  { key: "Mod-Shift-z", run: redo, preventDefault: true },
  ...defaultKeymap.filter((b) => !b.key || !appKeys.has(b.key)),
];

const same = (a: Format, b: Format) => a.heading === b.heading && a.block === b.block && a.quote === b.quote && a.codeBlock === b.codeBlock && [...a.inline].join() === [...b.inline].join();

/** A note's Markdown to write in, with a bar of formats above it. */
export default function NoteEditor({ text, change, focus }: { text: string; change: (text: string) => void; focus: boolean }) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(null);
  const changed = useRef(change);
  changed.current = change;
  // What was typed here and hasn't come back as `text` yet; React may bring it later than the next letter.
  const typed = useRef<string[]>([]);
  const restart = useRef<(text: string) => void>(() => {});
  const first = useRef({ text, focus });
  const [format, setFormat] = useState<Format>(() => formatState(text, 0, 0));

  useLayoutEffect(() => {
    // In a shadow root CodeMirror's styles are style sheet objects. In the page they would be a <style> element, which
    // the server's policy forbids.
    const root = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: "open" });
    const extensions = [
      history(),
      markdownLanguage,
      syntaxHighlighting(markdownStyle),
      EditorView.lineWrapping,
      Prec.high(keymap.of(keys)),
      placeholder(t("notes.hint")),
      EditorView.contentAttributes.of({ "aria-label": t("notes.text"), spellcheck: "true", autocorrect: "on", autocapitalize: "sentences" }),
      EditorView.updateListener.of(({ docChanged, selectionSet, state }) => {
        if (!docChanged && !selectionSet) return;
        const now = state.doc.toString();
        const { from, to } = state.selection.main;
        const next = formatState(now, from, to);
        setFormat((before) => (same(before, next) ? before : next));
        if (!docChanged) return;
        typed.current = [...typed.current.slice(-50), now];
        changed.current(now);
      }),
      theme,
    ];
    const made = new EditorView({ parent: root, root, state: EditorState.create({ doc: first.current.text, extensions }) });
    view.current = made;
    // Another tab wrote it: undoing must not bring back what stood here before.
    restart.current = (text) => made.setState(EditorState.create({ doc: text, selection: EditorSelection.cursor(Math.min(made.state.selection.main.head, text.length)), extensions }));
    // The editor comes a moment later than the page: by then somebody may be typing the title.
    if (first.current.focus && !document.activeElement?.matches("input")) made.focus();
    return () => {
      first.current = { text: made.state.doc.toString(), focus: made.hasFocus };
      made.destroy();
    };
  }, [t]);

  useEffect(() => {
    const own = typed.current.indexOf(text);
    if (own >= 0) {
      typed.current.splice(0, own + 1);
      return;
    }
    typed.current = [];
    if (view.current!.state.doc.toString() !== text) restart.current(text);
  }, [text]);

  const button = "grid size-11 flex-none place-items-center rounded-[11px] text-ink2 hover:bg-soft hover:text-ink aria-pressed:bg-soft aria-pressed:text-spot md:size-9";
  // The caret, and a phone's keyboard, stay where they are.
  const keep = { onPointerDown: (e: { preventDefault(): void }) => e.preventDefault(), onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };
  const run = (what: (view: EditorView) => void) => () => {
    what(view.current!);
    view.current!.focus();
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="toolbar" aria-label={t("format.bar")} className="flex flex-none gap-0.5 overflow-x-auto border-b border-line px-2 py-0.5 [scrollbar-width:none]">
        <button type="button" aria-label={t("format.undo")} title={t("format.undo")} className={button} {...keep} onClick={run(undo)}>
          <Undo2 size={18} strokeWidth={1.75} />
        </button>
        <button type="button" aria-label={t("format.redo")} title={t("format.redo")} className={button} {...keep} onClick={run(redo)}>
          <Redo2 size={18} strokeWidth={1.75} />
        </button>
        {tools.map(({ name, Icon, change, on }) => (
          <button key={name} type="button" aria-label={t(`format.${name}`)} title={t(`format.${name}`)} aria-pressed={on(format)} className={button} {...keep} onClick={run((v) => apply(v, change))}>
            <Icon size={18} strokeWidth={1.75} />
          </button>
        ))}
      </div>
      <div ref={host} data-testid="note-source" className="min-h-0 flex-1" />
    </div>
  );
}
