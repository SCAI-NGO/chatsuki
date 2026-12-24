// SPDX-License-Identifier: AGPL-3.0-or-later
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { connect } from "../state/connection";
import { Button } from "../ui/controls";

export const Wrong = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-danger">
    {children}
  </p>
);

/** Leaves for the server, where somebody signs in and lets Chatsuki in. */
export function SignIn({ label }: { label: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"busy" | "failed">();
  const go = async () => {
    setState("busy");
    try {
      await connect();
    } catch (e) {
      console.warn(e);
      setState("failed");
    }
  };
  return (
    <>
      {state === "failed" && <Wrong>{t("devices.unreachable")}</Wrong>}
      <Button look="main" className="justify-self-start" disabled={state === "busy"} onClick={() => void go()}>
        {state === "busy" ? t("lock.busy") : label}
      </Button>
    </>
  );
}
