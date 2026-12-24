// SPDX-License-Identifier: AGPL-3.0-or-later
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { shortModel } from "../models/records";
import { Switch } from "../ui/controls";
import { useExpert } from "./expert/services";
import { hostOf } from "./mcp/records";
import { useMcp } from "./mcp/services";
import { withTool } from "./toolbox";
import { useSearchers } from "./web/services";

/** Lets a persona, or one chat, use the web, the expert and the servers with tools. `always`: what the persona may anyway, and its name. */
export function ToolSwitches({ tools, change, always }: { tools: readonly string[]; change: (tools: string[]) => void; always?: { tools: readonly string[]; name: string } }) {
  const { t } = useTranslation();
  const { now } = useSearchers();
  const expert = useExpert();
  const servers = useMcp((m) => m.servers);
  const one = (tool: string, label: string, hint: string, there = true) => {
    const anyway = Boolean(always?.tools.includes(tool));
    return <Switch key={tool} label={label} hint={there && anyway ? t("tools.always", { name: always!.name }) : hint} disabled={!there || anyway} on={there && (anyway || tools.includes(tool))} change={(on) => change(withTool(tools, tool, on))} />;
  };
  return (
    <div className="grid">
      {one("web", t("tools.allow"), t(now ? "tools.allowText" : "tools.notConnected"), Boolean(now))}
      {one("expert", t("expert.allow"), expert ? t("expert.allowText", { model: shortModel(expert.model.model) }) : t("expert.notChosen"), Boolean(expert))}
      {servers.map((s) => one(s.id, t("mcp.allow", { name: s.name }), hostOf(s)))}
      {(!now || !expert || servers.length === 0) && (
        <Link to="/settings/tools" className="inline-flex min-h-11 items-center justify-self-start text-sm text-ink2 underline underline-offset-4 hover:text-ink">
          {t("tools.toSettings")}
        </Link>
      )}
    </div>
  );
}
