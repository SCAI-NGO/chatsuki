// SPDX-License-Identifier: AGPL-3.0-or-later
import { serviceAt, services } from "@chatsuki/models";
import { useTranslation } from "react-i18next";
import { useWays, type Way } from "../net/ways";
import { useConnection } from "../state/connection";
import type { Failure } from "../state/models";
import { hostOf } from "../sync/server";

const code = "mt-1.5 block w-full overflow-x-auto rounded-lg bg-soft px-3 py-2 font-mono text-[0.8125rem] whitespace-pre text-ink select-all";

/** Leads to where somebody lets a way call an address, if that is a page. */
export function AllowAt({ way }: { way: Way | undefined }) {
  const server = useConnection((c) => c.server);
  if (way?.by !== "hestia") return null;
  return (
    <a href={server} target="_blank" rel="noreferrer" className="justify-self-start font-semibold underline underline-offset-4">
      {hostOf(server)}
    </a>
  );
}

/** What went wrong with a server, and what to do about it. */
export function Trouble({ failure: { trouble, detail }, address, way }: { failure: Failure; address?: string; way?: Way }) {
  const { t } = useTranslation();
  const ways = useWays((w) => w.offered.length > 0);
  const origin = window.location.origin;
  // A page that came over https may ask only https, or this device and the home network.
  const blocked = trouble === "unreachable" && window.location.protocol === "https:" && address?.startsWith("http:");
  const isDirect = !way || way.by === "direct";
  const service = serviceAt(address ?? "");
  return (
    <div role="alert" className="grid gap-2 text-[0.9375rem] leading-snug text-ink2">
      <p>
        <b className="text-danger">{t(`trouble.${trouble}`)}</b> {trouble === "unreachable" && service ? (services[service].closed && isDirect ? t("models.closed", { name: services[service].name }) : t("voice.trouble.unreachableWhy")) : trouble === "unreachable" && !isDirect ? t("trouble.running") : (trouble !== "refused" || detail) && t(`trouble.${trouble}Why`)}
      </p>
      {detail && <p className="rounded-lg bg-soft px-3 py-2 text-sm [overflow-wrap:anywhere]">{detail}</p>}
      {trouble === "forbidden" && <AllowAt way={way} />}
      {trouble === "unreachable" && isDirect && !service && (
        <>
          <ul className="grid list-disc gap-1.5 pl-5">
            <li>{t("trouble.running")}</li>
            {blocked && <li>{t("trouble.allowHome")}</li>}
            <li>
              {t("trouble.letIn")}
              <code className={code}>{`OLLAMA_ORIGINS=${origin}`}</code>
            </li>
            {address?.startsWith("https:") && ways && <li>{t("trouble.otherWay")}</li>}
          </ul>
          <details>
            <summary className="cursor-pointer font-semibold">{t("trouble.where")}</summary>
            <dl className="grid gap-2 pt-2 text-sm">
              <div>
                <dt className="font-semibold">Linux{/* i18n-ignore */}</dt>
                <dd>
                  <code className={code}>{`sudo systemctl edit ollama.service\n\n[Service]\nEnvironment="OLLAMA_ORIGINS=${origin}"\n\nsudo systemctl restart ollama`}</code>
                </dd>
              </div>
              <div>
                <dt className="font-semibold">macOS{/* i18n-ignore */}</dt>
                <dd>
                  <code className={code}>{`launchctl setenv OLLAMA_ORIGINS "${origin}"`}</code>
                </dd>
              </div>
              <div>
                <dt className="font-semibold">Windows{/* i18n-ignore */}</dt>
                <dd>
                  <code className={code}>{`setx OLLAMA_ORIGINS "${origin}"`}</code>
                </dd>
              </div>
            </dl>
            <p className="pt-2 text-sm">{t("trouble.restart")}</p>
          </details>
        </>
      )}
    </div>
  );
}
