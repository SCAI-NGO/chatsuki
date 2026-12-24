// SPDX-License-Identifier: AGPL-3.0-or-later
import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { Check, Code, Copy, Download, Eye } from "lucide-react";
import { common, createLowlight } from "lowlight";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { IconButton } from "../controls";
import { download } from "../download";
import { DiagramPicture, PagePreview, SvgPreview, useDiagram } from "./Preview";

const lowlight = createLowlight(common);
/** Lines shown of a long block until somebody wants all. */
const most = 24;
/** Colouring much more than this takes noticeably long, and with every piece of an answer again. */
const longest = 60_000;

const endings: Record<string, string> = { bash: "sh", shell: "sh", c: "c", cpp: "cpp", csharp: "cs", css: "css", diff: "diff", go: "go", graphql: "graphql", html: "html", ini: "ini", java: "java", javascript: "js", json: "json", kotlin: "kt", latex: "tex", less: "less", lua: "lua", makefile: "mk", markdown: "md", mermaid: "mmd", perl: "pl", php: "php", python: "py", r: "r", ruby: "rb", rust: "rs", scss: "scss", sql: "sql", svg: "svg", swift: "swift", tex: "tex", toml: "toml", typescript: "ts", xml: "xml", yaml: "yaml" };
/** What a file in this language ends with. Many models write the ending as the language already. */
export const endingOf = (language: string): string => endings[language] ?? (/^[a-z0-9]{1,5}$/.test(language) ? language : "txt");

export function CodeBlock({ text, language, whole }: { text: string; language: string; /** Never folded. */ whole: boolean }) {
  const { t } = useTranslation();
  const lines = useMemo(() => text.split("\n").length, [text]);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const coloured = useMemo(
    () => (language && text.length < longest && lowlight.registered(language) ? toJsxRuntime(lowlight.highlight(language, text), { Fragment, jsx, jsxs }) : text),
    [text, language],
  );
  const canRun = language === "html" || language === "svg";
  const diagram = useDiagram(language === "mermaid" ? text : undefined);
  const drawn = diagram !== "wrong" && diagram;
  // A page runs only when somebody wants it to, and stops when its text changes. A diagram is a picture, and is just there.
  const [running, setRunning] = useState<string>();
  const [asCode, setAsCode] = useState(false);
  const preview = canRun ? running === text : Boolean(drawn) && !asCode;
  const folded = !whole && !open && lines > most + 6;
  const copy = () =>
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  return (
    <div className="code-block">
      <div className="flex items-center pl-4 font-sans text-[0.8125rem] text-ink3">
        <span className="min-w-0 flex-1 truncate">{language}</span>
        {(canRun || drawn) && (
          <button type="button" onClick={() => (canRun ? setRunning(preview ? undefined : text) : setAsCode(preview))} className="inline-flex min-h-10 flex-none items-center gap-1.5 rounded-lg px-2.5 font-semibold text-ink2 hover:text-ink">
            {preview ? <Code size={16} /> : <Eye size={16} />}
            {preview ? t("prose.code") : t("prose.preview")}
          </button>
        )}
        <IconButton label={copied ? t("lock.copied") : t("lock.copy")} className="size-10! text-ink3!" onClick={copy}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </IconButton>
        <IconButton label={t("prose.saveCode")} className="size-10! text-ink3!" onClick={() => download(new Blob([`${text}\n`], { type: "text/plain" }), `code.${endingOf(language)}`)}>
          <Download size={16} />
        </IconButton>
      </div>
      {preview && (canRun ? language === "svg" ? <SvgPreview svg={text} /> : <PagePreview html={text} /> : drawn && <DiagramPicture picture={drawn} />)}
      {diagram === "wrong" && <p className="px-4 pb-2 font-sans text-sm text-ink3">{t("prose.diagramWrong")}</p>}
      {!preview && (
        <pre className={folded ? "max-h-[36em] overflow-y-hidden!" : undefined}>
          <code>{coloured}</code>
        </pre>
      )}
      {folded && !preview && (
        <button type="button" onClick={() => setOpen(true)} className="min-h-11 w-full border-t border-line font-sans text-sm font-semibold text-ink2 hover:text-ink">
          {t("prose.allLines", { n: lines })}
        </button>
      )}
    </div>
  );
}
