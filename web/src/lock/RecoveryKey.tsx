// SPDX-License-Identifier: AGPL-3.0-or-later
import { Copy } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/controls";

/** A recovery key in its groups, to be written down. */
export const RecoveryKey = ({ written }: { written: string }) => (
  <p translate="no" data-testid="recovery-key" className="rounded-xl bg-soft p-4 font-mono text-[1.0625rem] leading-relaxed tracking-wide break-words text-ink select-all">
    {written.split("-").map((group, i) => (
      <span key={i}>
        {i > 0 && (
          <>
            -<wbr />
          </>
        )}
        {group}
      </span>
    ))}
  </p>
);

export function CopyButton({ text, label }: { text: string; label?: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Button onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>
      <Copy size={18} />
      <span role="status">{copied ? t("lock.copied") : (label ?? t("lock.copy"))}</span>
    </Button>
  );
}
