// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useScheme } from "../../theme/look";
import { configFor, drawDiagram, type Picture } from "./diagram";

/** A picture from memory. As an <img>, nothing in it runs or fetches anything. */
function useSvg(svg: string | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (svg === undefined) return;
    const made = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    setUrl(made);
    return () => {
      setUrl(undefined);
      URL.revokeObjectURL(made);
    };
  }, [svg]);
  return url;
}

/** A page in a frame that belongs to nobody: no storage, no network, no way into the app (public/frames/page.html). */
export function PagePreview({ html }: { html: string }) {
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const given = useRef(false);
  return (
    <iframe
      ref={frame}
      title={t("prose.previewOf")}
      sandbox="allow-scripts"
      src={`/frames/page.html?${__FRAMES__}`}
      className="paper block h-[min(70dvh,34rem)] w-full"
      onLoad={() => {
        // It loads a second time when the page has been written into it.
        if (given.current) return;
        given.current = true;
        frame.current!.contentWindow!.postMessage({ html }, "*");
      }}
    />
  );
}

export function SvgPreview({ svg }: { svg: string }) {
  const { t } = useTranslation();
  // In a page it goes without, in a picture it doesn't.
  const url = useSvg(useMemo(() => (/\sxmlns\s*=/.test(svg) ? svg : svg.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')), [svg]));
  return <div className="paper grid min-h-24 place-items-center p-3">{url && <img src={url} alt={t("prose.previewOf")} className="h-auto max-h-[70dvh] max-w-full" />}</div>;
}

/** A diagram's picture once the text has stopped growing. "wrong": it can't be drawn. */
export function useDiagram(text: string | undefined): Picture | "wrong" | undefined {
  const { colours, light } = useScheme();
  const [drawn, setDrawn] = useState<{ text: string; colours: object; picture: Picture | "wrong" }>();
  useEffect(() => {
    if (text === undefined) return;
    let wanted = true;
    const settled = setTimeout(() => void drawDiagram(text, configFor(colours, !light)).then((picture) => wanted && setDrawn({ text, colours, picture: picture ?? "wrong" })), 700);
    return () => {
      wanted = false;
      clearTimeout(settled);
    };
  }, [text, colours, light]);
  return drawn && drawn.text === text ? drawn.picture : undefined;
}

export function DiagramPicture({ picture }: { picture: Picture }) {
  const { t } = useTranslation();
  const url = useSvg(picture.svg);
  const [large, setLarge] = useState(false);
  return (
    <button type="button" aria-label={large ? t("prose.diagramFit") : t("prose.diagramLarge")} onClick={() => setLarge(!large)} className="block w-full overflow-auto bg-bg p-3">
      {url && <img src={url} width={picture.width} height={picture.height} alt={t("prose.diagram")} className={large ? "h-auto max-w-none" : "mx-auto h-auto max-w-full"} />}
    </button>
  );
}
