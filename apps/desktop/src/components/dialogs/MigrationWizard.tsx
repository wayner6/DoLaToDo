import { useEffect, useMemo, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, type GraphDeviceInfo, type GraphListRawLite } from "../../adapter/api";
import {
  applyGraphImport,
  type GraphListRaw,
  type GraphTaskRaw,
  type ImportStats,
  type MessageKey,
} from "@dolatodo/core";
import { useI18n } from "../../hooks/useI18n";
import { useStore } from "../../store/useStore";
import { Modal } from "./Modal";
import {
  BackIcon,
  CheckIcon,
  CheckSmallIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  OpenIcon,
  PersonIcon,
  WarningIcon,
} from "../ui/icons";

type Step = "config" | "auth" | "fetching" | "preview" | "done";

const WIZARD_STEP_KEYS: readonly MessageKey[] = [
  "migration.stepShort1",
  "migration.stepShort2",
  "migration.stepShort3",
  "migration.stepShort4",
];
const ENTRA_PORTAL_URL =
  "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade";

function stepIndex(step: Step): number {
  switch (step) {
    case "config":
      return 0;
    case "auth":
    case "fetching":
      return 1;
    case "preview":
      return 2;
    case "done":
      return 3;
  }
}

export function MigrationWizard() {
  const { t } = useI18n();
  const db = useStore((s) => s.db);
  const openDialog = useStore((s) => s.openDialog);
  const updateSettings = useStore((s) => s.updateSettings);
  const replaceDb = useStore((s) => s.replaceDb);

  const [step, setStep] = useState<Step>("config");
  const [clientId, setClientId] = useState(db.settings.graphClientId ?? "");
  const [guideOpen, setGuideOpen] = useState(false);
  const [device, setDevice] = useState<GraphDeviceInfo | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [lists, setLists] = useState<GraphListRawLite[]>([]);
  const [tasksByList, setTasksByList] = useState<Record<string, GraphTaskRaw[]>>(
    {},
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState("");
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<ImportStats | null>(null);
  const [copied, setCopied] = useState(false);

  const close = () => openDialog(null);

  const totals = useMemo(() => {
    let tasks = 0;
    let steps = 0;
    for (const id of selected) {
      const items = tasksByList[id] ?? [];
      tasks += items.length;
      for (const t of items) steps += t.checklistItems?.length ?? 0;
    }
    return { tasks, steps };
  }, [selected, tasksByList]);

  const start = async () => {
    setError(null);
    setAuthNotice(null);
    if (!clientId.trim()) {
      setError(t("migration.enterClientId"));
      return;
    }
    try {
      updateSettings({ graphClientId: clientId.trim() });
      const info = await api.graphDeviceStart(clientId.trim());
      setDevice(info);
      setStep("auth");
      try {
        await openUrl(info.verificationUri);
      } catch {
        /* 用户可手动打开 */
      }
    } catch (err) {
      setError(String(err));
    }
  };

  // 轮询设备码授权（网络抖动自动重试，直到成功、明确拒绝或设备码过期）
  useEffect(() => {
    if (step !== "auth" || !device) return;
    let disposed = false;
    let interval = Math.max(3, device.interval || 5);
    let consecutiveFailures = 0;
    const expiresAt = Date.now() + (device.expiresIn || 900) * 1000;
    let timer: ReturnType<typeof setTimeout>;

    const scheduleNext = (delaySec: number) => {
      if (disposed) return;
      if (Date.now() >= expiresAt) {
        setAuthNotice(null);
        setError(t("migration.codeExpired"));
        return;
      }
      timer = setTimeout(poll, delaySec * 1000);
    };

    const poll = async () => {
      try {
        const res = await api.graphPollToken(clientId.trim(), device.deviceCode);
        if (disposed) return;
        consecutiveFailures = 0;
        setAuthNotice(null);
        if (res.status === "ok" && res.accessToken) {
          setError(null);
          setToken(res.accessToken);
          setStep("fetching");
          return;
        }
        if (res.status === "pending") {
          scheduleNext(interval);
          return;
        }
        if (res.status === "slow_down") {
          interval += 5;
          scheduleNext(interval);
          return;
        }
        setError(res.message ?? t("migration.authIncomplete"));
      } catch {
        if (disposed) return;
        consecutiveFailures += 1;
        if (consecutiveFailures >= 2) {
          setAuthNotice(
            t("migration.networkRetry", { count: consecutiveFailures }),
          );
        }
        scheduleNext(Math.min(10, interval + consecutiveFailures));
      }
    };

    scheduleNext(interval);
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [step, device, clientId, t]);

  // 拉取全部列表与任务
  useEffect(() => {
    if (step !== "fetching" || !token) return;
    let disposed = false;
    (async () => {
      try {
        setProgress(t("migration.fetchingLists"));
        const all: GraphListRawLite[] = [];
        let next: string | null = null;
        do {
          const page = await api.graphListLists(token, next);
          all.push(...page.items);
          next = page.nextLink;
        } while (next);

        const byList: Record<string, GraphTaskRaw[]> = {};
        let done = 0;
        for (const list of all) {
          setProgress(
            t("migration.fetchingListProgress", {
              name: list.displayName ?? t("list.untitled"),
              current: done + 1,
              total: all.length,
            }),
          );
          let tnext: string | null = null;
          const items: GraphTaskRaw[] = [];
          do {
            const page = await api.graphListTasks(token, list.id, tnext);
            items.push(...(page.items as unknown as GraphTaskRaw[]));
            tnext = page.nextLink;
          } while (tnext);
          byList[list.id] = items;
          done++;
        }
        if (disposed) return;
        setLists(all);
        setTasksByList(byList);
        setSelected(new Set(all.map((l) => l.id)));
        setStep("preview");
      } catch (err) {
        if (!disposed) setError(String(err));
      }
    })();
    return () => {
      disposed = true;
    };
  }, [step, token, t]);

  const doImport = () => {
    try {
      const chosen = lists.filter((l) => selected.has(l.id));
      const filtered: Record<string, GraphTaskRaw[]> = {};
      for (const l of chosen) filtered[l.id] = tasksByList[l.id] ?? [];
      const result = applyGraphImport(
        db,
        db.deviceId,
        chosen as unknown as GraphListRaw[],
        filtered,
      );
      replaceDb(result.db);
      setStats(result.stats);
      setStep("done");
    } catch (err) {
      setError(String(err));
    }
  };

  const copyCode = async () => {
    if (!device) return;
    try {
      await navigator.clipboard.writeText(device.userCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const allSelected = lists.length > 0 && selected.size === lists.length;
  const toggleAll = () => {
    if (allSelected) setSelected(new Set());
    else setSelected(new Set(lists.map((l) => l.id)));
  };

  const activeIdx = stepIndex(step);

  return (
    <Modal
      title={t("migration.title")}
      onClose={close}
      footer={
        <>
          {step === "preview" ? (
            <button
              type="button"
              className="btn"
              onClick={() => setStep("config")}
            >
              <BackIcon size={14} /> {t("migration.prevStep")}
            </button>
          ) : null}
          <span className="spacer" />
          {step === "config" ? (
            <>
              <button type="button" className="btn" onClick={close}>
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void start()}
              >
                <PersonIcon size={14} /> {t("migration.signInMicrosoft")}
              </button>
            </>
          ) : null}
          {step === "preview" ? (
            <button
              type="button"
              className="btn primary"
              disabled={selected.size === 0}
              onClick={doImport}
            >
              <DownloadIcon size={14} />{" "}
              {t("migration.importSelected", { count: totals.tasks })}
            </button>
          ) : null}
          {step === "done" ? (
            <button type="button" className="btn primary" onClick={close}>
              {t("common.done")}
            </button>
          ) : null}
          {step === "auth" || step === "fetching" ? (
            <>
              {step === "auth" && error ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => void start()}
                >
                  {t("migration.retryDeviceCode")}
                </button>
              ) : null}
              <button type="button" className="btn" onClick={close}>
                {t("common.cancel")}
              </button>
            </>
          ) : null}
        </>
      }
    >
      <div className="wizard-steps" aria-label={t("migration.stepsAria")}>
        {WIZARD_STEP_KEYS.map((labelKey, idx) => {
          const done = idx < activeIdx;
          const active = idx === activeIdx;
          return (
            <div
              key={labelKey}
              className={`wizard-step ${active ? "active" : ""} ${
                done ? "done" : ""
              }`}
            >
              <span className="wizard-step-dot">
                {done ? <CheckSmallIcon size={11} /> : idx + 1}
              </span>
              <span className="wizard-step-label">{t(labelKey)}</span>
              {idx < WIZARD_STEP_KEYS.length - 1 ? (
                <span className="wizard-step-line" aria-hidden />
              ) : null}
            </div>
          );
        })}
      </div>

      {error ? (
        <div className="status-line error">
          <WarningIcon size={14} />
          <span>{error}</span>
        </div>
      ) : null}

      {step === "config" ? (
        <>
          <div className="form-row">
            <label htmlFor="graph-client-id">{t("migration.clientId")}</label>
            <input
              id="graph-client-id"
              type="text"
              value={clientId}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
              onChange={(e) => setClientId(e.target.value)}
            />
          </div>

          <div className="wizard-guide">
            <div className="wizard-guide-head">
              <button
                type="button"
                className="wizard-guide-toggle"
                aria-expanded={guideOpen}
                onClick={() => setGuideOpen((open) => !open)}
              >
                {guideOpen ? (
                  <ChevronDownIcon size={15} />
                ) : (
                  <ChevronRightIcon size={15} />
                )}
                <span>{t("migration.howToGetClientId")}</span>
              </button>
              <button
                type="button"
                className="wizard-link-btn"
                onClick={() => void openUrl(ENTRA_PORTAL_URL).catch(() => {})}
              >
                <span>{t("migration.openAzurePortal")}</span>
                <OpenIcon size={12} />
              </button>
            </div>
            {guideOpen ? (
              <ol className="wizard-guide-list">
                <li>{t("migration.guide1")}</li>
                <li>{t("migration.guide2")}</li>
                <li>{t("migration.guide3")}</li>
                <li>{t("migration.guide4")}</li>
                <li>{t("migration.guide5")}</li>
              </ol>
            ) : null}
          </div>
        </>
      ) : null}

      {step === "auth" && device ? (
        <div className="wizard-auth">
          <div className="code-card">
            <div className="code-card-value mono">{device.userCode}</div>
            <button
              type="button"
              className="btn small"
              onClick={() => void copyCode()}
            >
              <CopyIcon size={13} />
              {copied ? t("settings.copied") : t("migration.copyCode")}
            </button>
          </div>
          <div className="wizard-auth-status">
            {!error ? <span className="spinner" /> : null}
            <span>
              {error
                ? t("migration.authAborted")
                : authNotice ?? t("migration.enterCodeInBrowser")}
            </span>
            <button
              type="button"
              className="wizard-link-btn"
              onClick={() =>
                void openUrl(device.verificationUri).catch(() => {})
              }
            >
              <span>{t("migration.reopen")}</span>
              <OpenIcon size={12} />
            </button>
          </div>
        </div>
      ) : null}

      {step === "fetching" ? (
        <div className="wizard-loading">
          <span className="spinner" />
          <span>{progress || t("migration.fetchingDefault")}</span>
        </div>
      ) : null}

      {step === "preview" ? (
        <>
          <div className="wizard-preview-head">
            <span>
              {t("migration.previewSummary", {
                selected: selected.size,
                total: lists.length,
                tasks: totals.tasks,
              })}
              {totals.steps > 0
                ? t("migration.previewSteps", { steps: totals.steps })
                : ""}
            </span>
            <button
              type="button"
              className="wizard-link-btn"
              onClick={toggleAll}
            >
              {allSelected ? t("migration.deselectAll") : t("migration.selectAll")}
            </button>
          </div>
          <div className="list-picker">
            {lists.map((list) => {
              const count = tasksByList[list.id]?.length ?? 0;
              const checked = selected.has(list.id);
              return (
                <label key={list.id} className="check-row">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(list.id);
                      else next.delete(list.id);
                      setSelected(next);
                    }}
                  />
                  <span className="check-row-name">
                    {list.displayName ?? t("list.untitled")}
                  </span>
                  <span className="check-row-count">{count}</span>
                </label>
              );
            })}
          </div>
        </>
      ) : null}

      {step === "done" && stats ? (
        <div className="wizard-done">
          <div className="wizard-done-icon">
            <CheckIcon size={22} />
          </div>
          <div className="wizard-done-title">{t("migration.done")}</div>
          <div className="wizard-stats">
            <div className="wizard-stat-card">
              <div className="wizard-stat-num">{stats.createdLists}</div>
              <div className="wizard-stat-label">{t("migration.statCreatedLists")}</div>
            </div>
            <div className="wizard-stat-card">
              <div className="wizard-stat-num">{stats.createdTasks}</div>
              <div className="wizard-stat-label">{t("migration.statCreatedTasks")}</div>
            </div>
            <div className="wizard-stat-card">
              <div className="wizard-stat-num">{stats.skippedTasks}</div>
              <div className="wizard-stat-label">{t("migration.statSkippedTasks")}</div>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
