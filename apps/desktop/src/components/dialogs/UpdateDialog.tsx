import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import {
  extractReleaseNotes,
  formatAssetSize,
  releaseDownloadUrls,
  resolveUpdateMirrorUrl,
} from "@macrohard-todo/core";
import { api } from "../../adapter/api";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import type { DesktopUpdateCheckResult } from "../../utils/updater";
import { MarkdownReadonly } from "../task/MarkdownNotes";
import { DownloadIcon, OpenIcon, WarningIcon } from "../ui/icons";
import { Modal } from "./Modal";

interface ProgressPayload {
  downloaded: number;
  total: number;
  stage: "downloading" | "verifying";
}

interface UpdateDialogProps {
  info: DesktopUpdateCheckResult;
  onClose: () => void;
}

export function UpdateDialog({ info, onClose }: UpdateDialogProps) {
  const { t } = useI18n();
  const updateSettings = useStore((s) => s.updateSettings);

  const [status, setStatus] = useState<
    "idle" | "downloading" | "verifying" | "done" | "error"
  >("idle");
  const [progress, setProgress] = useState<{ downloaded: number; total: number }>({
    downloaded: 0,
    total: info.recommendedAsset?.size ?? 0,
  });
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<ProgressPayload>("update:download-progress", (event) => {
      if (!active) return;
      const p = event.payload;
      setProgress({ downloaded: p.downloaded, total: p.total });
      if (p.stage === "verifying") {
        setStatus("verifying");
      } else {
        setStatus("downloading");
      }
    })
      .then((fn) => {
        if (!active) {
          fn();
          return;
        }
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const notes = extractReleaseNotes(info.release.body);
  const asset = info.recommendedAsset;
  const isWinInstaller =
    info.platform.os === "windows" && info.platform.installKind === "installer";
  const isPortable =
    info.platform.os === "windows" && info.platform.installKind === "portable";

  const percent =
    progress.total > 0
      ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
      : 0;

  const openReleasePage = () => {
    void openUrl(info.release.htmlUrl).catch(() => {
      window.open(info.release.htmlUrl, "_blank", "noopener,noreferrer");
    });
  };

  const handleDownload = async () => {
    if (!asset) {
      openReleasePage();
      return;
    }
    setStatus("downloading");
    setErrorMessage(null);
    setResultMessage(null);
    setProgress({ downloaded: 0, total: asset.size });
    try {
      const mirrorSetting = useStore.getState().db.settings.updateMirrorUrl;
      const { tagName } = info.release;
      const checksums = info.checksumsAsset
        ? releaseDownloadUrls(tagName, info.checksumsAsset.name, mirrorSetting)
        : [];
      const res = await api.downloadUpdateAsset({
        sources: releaseDownloadUrls(tagName, asset.name, mirrorSetting).map(
          (assetUrl, i) => ({ assetUrl, checksumsUrl: checksums[i] }),
        ),
        fileName: asset.name,
        launchInstaller: isWinInstaller,
        mirrorUrl: resolveUpdateMirrorUrl(mirrorSetting),
      });
      setStatus("done");
      setResultMessage(
        res.launched
          ? t("updater.installerLaunched")
          : t(res.untrustedSource ? "updater.untrustedSource" : "updater.packageRevealed"),
      );
    } catch (err) {
      setStatus("error");
      setErrorMessage(t("updater.downloadFailed", { err: String(err) }));
    }
  };

  const handleSkip = () => {
    updateSettings({ skippedUpdateVersion: info.release.version });
    onClose();
  };

  const busy = status === "downloading" || status === "verifying";

  return (
    <Modal
      title={t("updater.availableTitle", { version: info.release.version })}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={handleSkip}
          >
            {t("updater.skipVersion")}
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={openReleasePage}
          >
            <OpenIcon size={13} />
            <span>{t("updater.openRelease")}</span>
          </button>
          {asset ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void handleDownload()}
            >
              <DownloadIcon size={13} />
              <span>
                {isWinInstaller
                  ? t("updater.downloadAndInstall")
                  : t("updater.downloadPackage")}
              </span>
            </button>
          ) : null}
        </>
      }
    >
      <div className="update-dialog-body">
        <div className="update-version-pill">
          {t("updater.currentToLatest", {
            current: info.currentVersion,
            latest: info.release.version,
          })}
        </div>

        <div className="update-notes-box">
          <div className="update-notes-title">{t("updater.releaseNotes")}</div>
          {notes ? (
            <MarkdownReadonly value={notes} />
          ) : (
            <div className="update-notes-empty">{t("updater.noNotes")}</div>
          )}
        </div>

        {asset ? (
          <div className="update-asset-meta">
            <span>
              {t("updater.recommendedPackage", { name: asset.name })}
              {asset.size > 0 ? ` (${formatAssetSize(asset.size)})` : ""}
            </span>
            {isPortable ? (
              <div className="update-portable-note">
                {t("updater.portableHint")}
              </div>
            ) : null}
          </div>
        ) : null}

        {busy ? (
          <div className="update-progress-wrap">
            <div className="update-progress-label">
              {status === "verifying"
                ? t("updater.verifying")
                : t("updater.downloading", { percent })}
            </div>
            <div className="update-progress-track">
              <div
                className="update-progress-bar"
                style={{ width: `${status === "verifying" ? 100 : percent}%` }}
              />
            </div>
          </div>
        ) : null}

        {status === "done" && resultMessage ? (
          <div className="status-line ok">{resultMessage}</div>
        ) : null}

        {status === "error" && errorMessage ? (
          <div className="status-line err">
            <WarningIcon size={14} />
            <span>{errorMessage}</span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
