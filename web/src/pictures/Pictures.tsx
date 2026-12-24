// SPDX-License-Identifier: AGPL-3.0-or-later
import { Download, ImageOff, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { loadSight, pictureOf, useSights, watchPictures } from "../state/pictures";
import { Button } from "../ui/controls";
import { download } from "../ui/download";
import type { Pictured } from "./picture";

/** A picture to show, for as long as it is shown. `away`: it isn't on this device. */
function usePicture(id: string): { blob?: Blob; url?: string; away: boolean } {
  const [found, setFound] = useState<{ id: string; blob?: Blob; url?: string; away: boolean }>();
  useEffect(() => {
    let here = true;
    let url: string | undefined;
    const look = async () => {
      if (url) return;
      const picture = await pictureOf(id).catch(() => undefined);
      if (!here || url) return;
      const blob = picture && new Blob([picture.bytes], { type: picture.type });
      if (blob) url = URL.createObjectURL(blob);
      setFound({ id, blob, url, away: !blob });
    };
    void look();
    // It may still be on its way from another device.
    const stop = watchPictures(() => void look());
    return () => {
      here = false;
      stop();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return found?.id === id ? found : { away: false };
}

function useSight(id: string) {
  // One that waits to be sent has none.
  const sent = id.includes("/");
  useEffect(() => void (sent && loadSight(id).catch(() => {})), [id, sent]);
  return useSights((s) => s.sights.get(id));
}

function Small({ picture, open, turn, alone }: { picture: Pictured; open: boolean; turn: () => void; alone: boolean }) {
  const { t } = useTranslation();
  const { url, away } = usePicture(picture.id);
  const sight = useSight(picture.id);
  const { name, width, height } = picture;
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={name}
      title={name}
      onClick={turn}
      // Its place is there before it is, so that nothing jumps.
      style={alone ? { aspectRatio: `${width} / ${height}`, width: `min(100%, ${Math.round((260 * width) / Math.max(1, height))}px, ${width}px)` } : undefined}
      className={`grid min-h-11 min-w-11 place-items-center overflow-hidden rounded-xl bg-soft ring-1 ring-line ${alone ? "" : "size-24"} ${open ? "ring-2! ring-spot!" : ""}`}
    >
      {url ? <img src={url} alt={sight?.text ?? name} className="size-full object-cover" /> : away && <ImageOff aria-label={t("talk.pictureAway")} size={20} className="text-ink3" />}
    </button>
  );
}

function Large({ picture, close }: { picture: Pictured; close: () => void }) {
  const { t } = useTranslation();
  const { blob, url, away } = usePicture(picture.id);
  const sight = useSight(picture.id);
  const { name, width, height } = picture;
  return (
    <figure className="grid grid-cols-1 gap-3 rounded-2xl bg-side p-3 text-left">
      {away ? <p className="p-2 text-ink2">{t("talk.pictureAway")}</p> : url && (
        <img src={url} alt={sight?.text ?? name} width={width} height={height} onClick={close} onLoad={(e) => e.currentTarget.scrollIntoView({ block: "nearest" })} className="h-auto max-h-[70dvh] w-auto max-w-full cursor-zoom-out justify-self-center rounded-lg object-contain" />
      )}
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-ink3">
        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
        <span className="flex gap-2">
          {blob && (
            <Button onClick={() => download(blob, name)}>
              <Download size={18} />
              {t("talk.pictureSave")}
            </Button>
          )}
          <Button aria-expanded onClick={close}>
            {t("talk.pictureClose")}
          </Button>
        </span>
      </figcaption>
      {sight && (
        <div className="text-sm text-ink2">
          <p className="font-semibold">{t("talk.pictureSeen", { model: sight.model })}</p>
          <p lang="en" className="max-h-[40dvh] overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{sight.text}</p>
        </div>
      )}
    </figure>
  );
}

/** Pictures that were given along, small; a tap opens one below, as large as there is room. */
export function Pictures({ pictures, remove, theirs }: { pictures: readonly Pictured[]; remove?: (id: string) => void; /** At an answer, on the other side. */ theirs?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string>();
  if (pictures.length === 0) return null;
  const shown = pictures.find((p) => p.id === open);
  const alone = !remove && pictures.length === 1;
  const close = () => setOpen(undefined);
  // It is there already, only smaller.
  if (alone && shown) return <Large picture={shown} close={close} />;
  return (
    <div className="grid w-full min-w-0 grid-cols-1 gap-2">
      <ul className={`flex flex-wrap gap-2 ${remove || theirs ? "" : "justify-end"}`}>
        {pictures.map((p) => (
          <li key={p.id} className={`relative ${alone ? `flex w-full ${theirs ? "" : "justify-end"}` : ""}`}>
            <Small picture={p} open={open === p.id} turn={() => setOpen(open === p.id ? undefined : p.id)} alone={alone} />
            {remove && (
              <button type="button" aria-label={t("talk.detach", { name: p.name })} title={t("talk.detach", { name: p.name })} onClick={() => remove(p.id)} className="absolute top-0 right-0 grid size-11 place-items-start justify-items-end p-1.5">
                <span className="grid size-6 place-items-center rounded-full bg-raise text-ink shadow ring-1 ring-line">
                  <X size={15} />
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {shown && <Large picture={shown} close={close} />}
    </div>
  );
}
