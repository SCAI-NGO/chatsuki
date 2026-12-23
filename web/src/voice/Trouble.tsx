// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { AllowAt } from "../models/Trouble";
import type { Way } from "../net/ways";
import { isClosed, type VoiceFailure } from "./failure";

/** What went wrong with a voice or a microphone, and what helps. */
export function VoiceTrouble({ failure: { trouble, detail }, way }: { failure: VoiceFailure; way?: Way }) {
  const { t } = useTranslation();
  return (
    <div role="alert" className="grid min-w-0 gap-1.5 text-[0.9375rem] leading-snug text-ink2">
      <p>
        <b className="text-danger">{isClosed(trouble) ? t(`trouble.${trouble}`) : t(`voice.trouble.${trouble}`)}</b> {isClosed(trouble) ? t(`trouble.${trouble}Why`) : t(`voice.trouble.${trouble}Why`)}
      </p>
      {trouble === "forbidden" && <AllowAt way={way} />}
      {detail && <p className="rounded-lg bg-soft px-3 py-2 text-sm [overflow-wrap:anywhere]">{detail}</p>}
    </div>
  );
}
