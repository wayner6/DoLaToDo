import { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  AGENT_BRIDGE_DOCS_URL,
  buildAgentEnvSnippet,
  buildAgentMcpSnippet,
  createLogger,
  formatLogError,
  getAgentBridgeReadiness,
} from "@dolatodo/core";
import { api } from "../../adapter/api";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { Modal } from "./Modal";
import {
  CheckIcon,
  CompletedIcon,
  CopyIcon,
  InfoIcon,
  OpenIcon,
  WarningIcon,
} from "../ui/icons";

const log = createLogger("desktop.agentGuide");

type GuideTab = "mcp" | "cli";

export function AgentBridgeDialog() {
  const { t } = useI18n();
  const settings = useStore((s) => s.db.settings);
  const openDialog = useStore((s) => s.openDialog);

  const [tab, setTab] = useState<GuideTab>("mcp");
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [scriptsDir, setScriptsDir] = useState<string | null>(null);

  useEffect(() => {
    api
      .agentScriptsDir()
      .then(setScriptsDir)
      .catch((err: unknown) => log.warn("prepare agent scripts failed", { error: formatLogError(err) }));
  }, []);

  const readiness = useMemo(
    () => getAgentBridgeReadiness(settings),
    [settings.webdavUrl, settings.webdavUser, settings.webdavEncrypt],
  );

  const snippet = useMemo(
    () =>
      tab === "mcp"
        ? buildAgentMcpSnippet(settings, scriptsDir)
        : buildAgentEnvSnippet(settings, scriptsDir),
    [tab, settings.webdavUrl, settings.webdavUser, scriptsDir],
  );

  const close = () => openDialog(null);

  const copySnippet = async () => {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(t("agentGuide.copyFailed"));
    }
  };

  const openDocs = async () => {
    try {
      await openUrl(AGENT_BRIDGE_DOCS_URL);
    } catch {
      window.open(AGENT_BRIDGE_DOCS_URL, "_blank", "noopener,noreferrer");
    }
  };

  const statusTone =
    readiness.status === "ready"
      ? "success"
      : readiness.status === "encrypted_unsupported"
        ? "error"
        : "warn";

  const statusText =
    readiness.status === "ready"
      ? t("agentGuide.readyBanner")
      : readiness.status === "encrypted_unsupported"
        ? t("agentGuide.encryptedBanner")
        : t("agentGuide.needSyncBanner");

  return (
    <Modal
      wide
      title={t("agentGuide.title")}
      onClose={close}
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => void openDocs()}
          >
            <OpenIcon size={14} />
            {t("agentGuide.openDocs")}
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            onClick={() => void copySnippet()}
          >
            {copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
            {copied ? t("agentGuide.copied") : t("agentGuide.copyConfig")}
          </button>
          <button type="button" className="btn primary" onClick={close}>
            {t("common.done")}
          </button>
        </>
      }
    >
      <div className={`status-line agent-guide-status ${statusTone}`}>
        {readiness.status === "ready" ? (
          <CompletedIcon size={15} />
        ) : (
          <WarningIcon size={15} />
        )}
        <span className="status-line-text">{statusText}</span>
        {readiness.status !== "ready" ? (
          <button
            type="button"
            className="settings-chip-btn primary"
            onClick={() => openDialog("sync")}
          >
            {t("agentGuide.configureWebdav")}
          </button>
        ) : null}
      </div>

      <div
        className="segmented"
        role="tablist"
        aria-label={t("agentGuide.tabsAria")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "mcp"}
          className={`segmented-item ${tab === "mcp" ? "active" : ""}`}
          onClick={() => {
            setTab("mcp");
            setCopied(false);
            setCopyError(null);
          }}
        >
          {t("agentGuide.tabMcp")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "cli"}
          className={`segmented-item ${tab === "cli" ? "active" : ""}`}
          onClick={() => {
            setTab("cli");
            setCopied(false);
            setCopyError(null);
          }}
        >
          {t("agentGuide.tabCli")}
        </button>
      </div>

      <div className="agent-code-card">
        <div className="agent-code-head">
          <span className="agent-code-label">
            {tab === "mcp"
              ? t("agentGuide.mcpLabel")
              : t("agentGuide.cliLabel")}
          </span>
          <button
            type="button"
            className="settings-chip-btn"
            onClick={() => void copySnippet()}
          >
            {copied ? t("agentGuide.copied") : t("agentGuide.copyConfig")}
          </button>
        </div>
        <pre className="agent-code-pre">
          <code>{snippet}</code>
        </pre>
      </div>

      {copyError ? (
        <div className="status-line error" style={{ marginTop: 10 }}>
          <WarningIcon size={15} />
          <span className="status-line-text">{copyError}</span>
        </div>
      ) : null}

      <div className="dialog-meta-bar">
        <InfoIcon size={14} strokeWidth={1.6} />
        <span>{t("agentGuide.passwordNote")}</span>
      </div>
    </Modal>
  );
}
