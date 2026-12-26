import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { createLogger, formatLogError } from "@dolatodo/core";
import { agentCommand, useAgentAccess } from "../../agent/access";
import { useAutostart } from "../../hooks/useAutostart";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { CheckIcon, CopyIcon, OpenIcon, WarningIcon } from "../ui/icons";
import { SettingGroup, SettingToggleRow } from "../ui/SettingRow";
import { Modal } from "./Modal";

const log = createLogger("desktop.agent");
const REPO_URL = "https://github.com/wayner6/DoLaToDo/blob/master/";

export function AgentDialog() {
  const { t, locale } = useI18n();
  const openDialog = useStore((s) => s.openDialog);
  const access = useAgentAccess();
  const autostart = useAutostart();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void autostart.refresh();
  }, [autostart.refresh]);

  const prompt = t("agent.prompt", { command: agentCommand(access.program) });

  const attempt = async (action: () => Promise<void>, failed: (err: string) => string) => {
    setError(null);
    try {
      await action();
    } catch (err) {
      log.warn("agent settings action failed", { error: formatLogError(err) });
      setError(failed(String(err)));
    }
  };

  const copyPrompt = () =>
    attempt(
      async () => {
        await navigator.clipboard.writeText(prompt);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      },
      () => t("agent.copyFailed"),
    );

  const openDocs = () => {
    const url = encodeURI(REPO_URL + (locale === "zh-CN" ? "README.md#ai-接入" : "README.en.md#ai-access"));
    void openUrl(url).catch(() => window.open(url, "_blank", "noopener,noreferrer"));
  };

  return (
    <Modal
      wide
      title={t("agent.title")}
      onClose={() => openDialog(null)}
      footer={
        <>
          <button type="button" className="btn" onClick={openDocs}>
            <OpenIcon size={14} />
            {t("agent.openDocs")}
          </button>
          <span className="spacer" />
          <button type="button" className="btn primary" onClick={() => openDialog(null)}>
            {t("common.done")}
          </button>
        </>
      }
    >
      <p className="agent-intro">{t("agent.intro")}</p>
      <SettingGroup>
        <SettingToggleRow
          label={t("agent.allow")}
          description={t("agent.allowHint")}
          checked={access.enabled}
          onChange={(enabled) =>
            void attempt(
              () => access.setEnabled(enabled),
              (err) => t("agent.toggleFailed", { err }),
            )
          }
        />
        <SettingToggleRow
          label={t("settings.autostartSystem")}
          description={t("agent.autostartHint")}
          checked={autostart.enabled}
          onChange={(enabled) =>
            void attempt(
              () => autostart.setEnabled(enabled),
              (err) => t("settings.autostartFailed", { err }),
            )
          }
        />
      </SettingGroup>

      {access.enabled ? (
        <>
          <div className="agent-code-card">
            <div className="agent-code-head">
              <span className="agent-code-label">{t("agent.promptLabel")}</span>
              <button
                type="button"
                className="settings-chip-btn primary"
                onClick={() => void copyPrompt()}
              >
                {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                {copied ? t("agent.copied") : t("agent.copyPrompt")}
              </button>
            </div>
            <pre className="agent-code-pre">{prompt}</pre>
          </div>
          <p className="agent-intro">{t("agent.example")}</p>
        </>
      ) : null}

      {error ? (
        <div className="status-line error" role="alert">
          <WarningIcon size={15} />
          <span className="status-line-text">{error}</span>
        </div>
      ) : null}
    </Modal>
  );
}
