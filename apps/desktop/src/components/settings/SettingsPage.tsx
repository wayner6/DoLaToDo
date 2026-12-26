import { useEffect, useState, type ReactNode } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../../adapter/api";
import { Keyboard } from "lucide-react";
import { useI18n } from "../../hooks/useI18n";
import { SHORTCUTS } from "../../utils/shortcuts";
import {
  createLogger,
  formatLogError,
  getAgentBridgeReadiness,
  getWeekStartOptions,
  normalizeDb,
  normalizeDesktopWidgetSettings,
  prepareBackupRestore,
  DESKTOP_WIDGET_SIZE_PRESETS,
  profileDisplay,
  resolveProfile,
  validateDB,
  type AccentColorPreset,
  type AppBadgeMode,
  type CloseBehavior,
  type DesktopWidgetPinMode,
  type DesktopWidgetSizePreset,
  type DesktopWidgetThemeMode,
  type FontSizePreset,
  type GlassBackdrop,
  type GlassIntensity,
  type LanguageSetting,
  type MessageKey,
  type MyDayRolloverMode,
  type StartupViewMode,
  formatFileSize,
  type ToggleableSmartViewId,
  type UiDensity,
  type WeekStartsOnSetting,
} from "@dolatodo/core";
import { useStore } from "../../store/useStore";
import { useAvatar } from "../../hooks/useAvatar";
import { assetUrl } from "../../theme/themes";
import { Modal } from "../dialogs/Modal";
import { UpdateDialog } from "../dialogs/UpdateDialog";
import { GlassSelect } from "../ui/GlassSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import {
  checkForDesktopUpdate,
  type DesktopUpdateCheckResult,
} from "../../utils/updater";
import { playCompletionChime } from "../../utils/sound";
import {
  AllIcon,
  BackIcon,
  BellIcon,
  BotIcon,
  CalendarDaysIcon,
  CalendarIcon,
  ChevronRightIcon,
  ClockIcon,
  CloseIcon,
  CloudIcon,
  CompletedIcon,
  CopyIcon,
  DownloadIcon,
  EditIcon,
  FolderIcon,
  InfoIcon,
  LightbulbIcon,
  OpenIcon,
  PinIcon,
  RefreshIcon,
  SlidersIcon,
  SparklesIcon,
  StarFilledIcon,
  StarOutlineIcon,
  SunIcon,
  SunriseIcon,
  TrashIcon,
  UploadIcon,
} from "../ui/icons";

type DataDirStatus =
  | { state: "loading" }
  | { state: "ready"; path: string }
  | { state: "unavailable" };

type SettingsTab =
  | "general"
  | "views"
  | "widget"
  | "notifications"
  | "syncData"
  | "shortcuts"
  | "about";

const SETTINGS_NAV: readonly {
  id: SettingsTab;
  labelKey: MessageKey;
  Icon: typeof SlidersIcon;
}[] = [
  { id: "general", labelKey: "settings.section.general", Icon: SlidersIcon },
  { id: "widget", labelKey: "widget.title", Icon: PinIcon },
  {
    id: "notifications",
    labelKey: "settings.section.notifications",
    Icon: BellIcon,
  },
  { id: "syncData", labelKey: "settings.section.syncData", Icon: CloudIcon },
  { id: "shortcuts", labelKey: "settings.section.shortcuts", Icon: Keyboard },
  { id: "about", labelKey: "settings.section.about", Icon: InfoIcon },
];

const SMART_LIST_SETTINGS: {
  id: ToggleableSmartViewId;
  labelKey: MessageKey;
  Icon: typeof StarOutlineIcon;
  color: string;
}[] = [
  {
    id: "tomorrow",
    labelKey: "view.tomorrow",
    Icon: SunriseIcon,
    color: "var(--accent)",
  },
  {
    id: "important",
    labelKey: "view.important",
    Icon: StarOutlineIcon,
    color: "var(--text-secondary)",
  },
  {
    id: "planned",
    labelKey: "view.planned",
    Icon: CalendarIcon,
    color: "var(--text-secondary)",
  },
  {
    id: "calendar",
    labelKey: "view.calendar",
    Icon: CalendarDaysIcon,
    color: "var(--accent)",
  },
  {
    id: "completed",
    labelKey: "view.completed",
    Icon: CompletedIcon,
    color: "var(--smart-red)",
  },
  {
    id: "all",
    labelKey: "view.all",
    Icon: AllIcon,
    color: "var(--smart-red)",
  },
];

const THEME_OPTIONS: readonly {
  value: "light" | "dark" | "system";
  labelKey: MessageKey;
}[] = [
  { value: "light", labelKey: "theme.light" },
  { value: "dark", labelKey: "theme.dark" },
  { value: "system", labelKey: "theme.system" },
];

const BACKDROP_OPTIONS: readonly {
  value: GlassBackdrop;
  labelKey: MessageKey;
  swatch: string;
}[] = [
  { value: "mist", labelKey: "settings.backdrop.mist", swatch: "linear-gradient(135deg,#bfdbfe,#e0e7ff)" },
  { value: "aurora", labelKey: "settings.backdrop.aurora", swatch: "linear-gradient(135deg,#c4b5fd,#a5f3fc)" },
  { value: "warm", labelKey: "settings.backdrop.warm", swatch: "linear-gradient(135deg,#fed7aa,#fde68a)" },
  { value: "sage", labelKey: "settings.backdrop.sage", swatch: "linear-gradient(135deg,#a7f3d0,#bae6fd)" },
  { value: "minimal", labelKey: "settings.backdrop.minimal", swatch: "linear-gradient(135deg,#e2e8f0,#f1f5f9)" },
];

const GLASS_INTENSITY_OPTIONS: readonly {
  value: GlassIntensity;
  labelKey: MessageKey;
}[] = [
  { value: "subtle", labelKey: "settings.glass.subtle" },
  { value: "balanced", labelKey: "settings.glass.balanced" },
  { value: "vivid", labelKey: "settings.glass.vivid" },
];

const ACCENT_OPTIONS: readonly {
  value: AccentColorPreset;
  labelKey: MessageKey;
  color: string;
}[] = [
  { value: "sapphire", labelKey: "settings.accent.sapphire", color: "#0a84ff" },
  { value: "emerald", labelKey: "settings.accent.emerald", color: "#10b981" },
  { value: "violet", labelKey: "settings.accent.violet", color: "#7c3aed" },
  { value: "amber", labelKey: "settings.accent.amber", color: "#d97706" },
  { value: "rose", labelKey: "settings.accent.rose", color: "#e11d48" },
  { value: "teal", labelKey: "settings.accent.teal", color: "#0d9488" },
];

const FONT_SIZE_OPTIONS: readonly {
  value: FontSizePreset;
  labelKey: MessageKey;
}[] = [
  { value: "small", labelKey: "settings.fontSize.small" },
  { value: "medium", labelKey: "settings.fontSize.medium" },
  { value: "large", labelKey: "settings.fontSize.large" },
];

const DENSITY_OPTIONS: readonly {
  value: UiDensity;
  labelKey: MessageKey;
}[] = [
  { value: "compact", labelKey: "settings.density.compact" },
  { value: "comfortable", labelKey: "settings.density.comfortable" },
  { value: "spacious", labelKey: "settings.density.spacious" },
];

const CLOSE_BEHAVIOR_OPTIONS: readonly {
  value: CloseBehavior;
  labelKey: MessageKey;
}[] = [
  { value: "tray", labelKey: "settings.closeBehavior.tray" },
  { value: "quit", labelKey: "settings.closeBehavior.quit" },
];

const STARTUP_VIEW_OPTIONS: readonly {
  value: StartupViewMode;
  labelKey: MessageKey;
}[] = [
  { value: "all", labelKey: "settings.startupView.all" },
  { value: "important", labelKey: "settings.startupView.important" },
  { value: "calendar", labelKey: "settings.startupView.calendar" },
  { value: "tags", labelKey: "settings.startupView.tags" },
  { value: "last", labelKey: "settings.startupView.last" },
];

const IS_MACOS =
  typeof navigator !== "undefined" &&
  /Mac/i.test(navigator.platform || navigator.userAgent);

const LANGUAGE_OPTIONS: readonly {
  value: LanguageSetting;
  labelKey: MessageKey;
}[] = [
  { value: "system", labelKey: "language.system" },
  { value: "en", labelKey: "language.en" },
  { value: "zh-CN", labelKey: "language.zhCN" },
];

const APP_BADGE_OPTIONS: readonly {
  value: AppBadgeMode;
  labelKey: MessageKey;
}[] = [
  { value: "off", labelKey: "notifications.badgeOff" },
  { value: "myday", labelKey: "notifications.badgeMyDay" },
  { value: "overdue_and_today", labelKey: "notifications.badgeOverdueToday" },
];

const PURGE_DAY_PRESETS = [0, 7, 14, 30, 90, 180, 365] as const;
const APP_VERSION =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.1.0";
const REPO_URL = "https://github.com/wayner6/DoLaToDo";
const CHANGELOG_URL = `${REPO_URL}/blob/master/CHANGELOG.md`;
const BUG_REPORT_URL = `${REPO_URL}/issues/new?template=bug_report.yml`;
const FEATURE_REQUEST_URL = `${REPO_URL}/issues/new?template=feature_request.yml`;

export function SettingsPage() {
  const { locale, t } = useI18n();
  const db = useStore((s) => s.db);
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const closeSettings = useStore((s) => s.closeSettings);
  const openDialog = useStore((s) => s.openDialog);
  const updateSettings = useStore((s) => s.updateSettings);
  const updateProfile = useStore((s) => s.updateProfile);
  const exportJson = useStore((s) => s.exportJson);
  const importJson = useStore((s) => s.importJson);
  const replaceDb = useStore((s) => s.replaceDb);
  const confirmDelete = useStore((s) => s.confirmDelete);
  const exportCsv = useStore((s) => s.exportCsv);
  const importCsv = useStore((s) => s.importCsv);
  const previewCsvImport = useStore((s) => s.previewCsvImport);
  const syncNow = useStore((s) => s.syncNow);
  const sync = useStore((s) => s.sync);
  const scanRemoteAttachments = useStore((s) => s.scanRemoteAttachments);
  const deleteRemoteAttachments = useStore((s) => s.deleteRemoteAttachments);
  const { avatarUrl, hasCustomAvatar, pickAvatar, clearAvatar } = useAvatar();

  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [localBackups, setLocalBackups] = useState<
    { name: string; size: number; modifiedAt: number }[]
  >([]);
  const [dataDirStatus, setDataDirStatus] = useState<DataDirStatus>({
    state: "loading",
  });
  const [autostart, setAutostart] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [copiedAbout, setCopiedAbout] = useState(false);
  const [starBannerVisible, setStarBannerVisible] = useState(true);
  const [editingProfile, setEditingProfile] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [subtitleDraft, setSubtitleDraft] = useState("");
  const [message, setMessage] = useState<
    { kind: "ok" | "err" | "info"; text: string } | null
  >(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<
    { kind: "ok" | "err" | "available"; text: string } | null
  >(null);
  const [updateInfo, setUpdateInfo] = useState<DesktopUpdateCheckResult | null>(
    null,
  );
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .dataDir()
      .then((path) => {
        if (!alive) return;
        setDataDirStatus(
          path ? { state: "ready", path } : { state: "unavailable" },
        );
      })
      .catch(() => {
        if (alive) setDataDirStatus({ state: "unavailable" });
      });
    isEnabled()
      .then((enabled) => {
        if (alive) setAutostart(enabled);
      })
      .catch(() => {
        if (alive) setAutostart(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const settings = db.settings;
  const rawProfile = resolveProfile(db);
  const profile = profileDisplay(db);
  const widgetPrefs = normalizeDesktopWidgetSettings(settings.desktopWidget);

  const updateWidgetPrefs = (patch: Partial<typeof widgetPrefs>) => {
    const withSize =
      patch.sizePreset &&
      patch.sizePreset !== "custom" &&
      patch.width === undefined
        ? {
            ...patch,
            ...DESKTOP_WIDGET_SIZE_PRESETS[patch.sizePreset],
          }
        : patch;
    const next = normalizeDesktopWidgetSettings({
      ...widgetPrefs,
      ...withSize,
    });
    updateSettings({ desktopWidget: next });
    if (patch.enabled === true) {
      void api.openWidgetWindow(next).catch((err) => {
        createLogger("desktop.settings").debug("openWidgetWindow failed", {
          error: formatLogError(err),
        });
      });
    } else if (patch.enabled === false) {
      void api.closeWidgetWindow().catch((err) => {
        createLogger("desktop.settings").debug("closeWidgetWindow failed", {
          error: formatLogError(err),
        });
      });
    } else if (
      next.enabled &&
      (patch.pinMode !== undefined ||
        patch.locked !== undefined ||
        patch.sizePreset !== undefined ||
        patch.clickThrough !== undefined)
    ) {
      void api
        .setWidgetWindowOptions({
          pinMode: next.pinMode,
          locked: next.locked,
          width: next.width,
          height: next.height,
          clickThrough: next.clickThrough,
        })
        .catch((err) => {
          createLogger("desktop.settings").debug("setWidgetWindowOptions failed", {
            error: formatLogError(err),
          });
        });
    }
  };

  const startEditProfile = () => {
    setNameDraft(rawProfile.name ?? "");
    setSubtitleDraft(rawProfile.subtitle ?? "");
    setEditingProfile(true);
  };

  const saveProfile = () => {
    updateProfile({
      name: undefined,
      subtitle: subtitleDraft.trim() || undefined,
    });
    setEditingProfile(false);
  };

  const toggleAutostart = async (next: boolean) => {
    try {
      if (next) await enable();
      else await disable();
      setAutostart(await isEnabled());
    } catch (err) {
      setMessage({
        kind: "err",
        text: t("settings.autostartFailed", { err: String(err) }),
      });
    }
  };

  const toggleSmartList = (id: ToggleableSmartViewId, visible: boolean) => {
    updateSettings({
      smartListVisibility: {
        ...settings.smartListVisibility,
        [id]: visible,
      },
    });
    if (!visible && view.type === "smart" && view.id === id) {
      setView({ type: "smart", id: "all" });
    }
  };

  const copyDataDir = async () => {
    if (dataDirStatus.state !== "ready") return;
    try {
      await navigator.clipboard.writeText(dataDirStatus.path);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1800);
    } catch {
      setMessage({ kind: "err", text: t("settings.copyPathFailed") });
    }
  };

  const handleCheckUpdate = async () => {
    if (updateChecking) return;
    setUpdateChecking(true);
    setUpdateStatus(null);
    try {
      const res = await checkForDesktopUpdate(settings.updateMirrorUrl);
      updateSettings({ lastUpdateCheckAt: Date.now() });
      if (res.hasUpdate) {
        setUpdateInfo(res);
        setUpdateStatus({
          kind: "available",
          text: t("updater.availableShort", { version: res.release.version }),
        });
        setUpdateDialogOpen(true);
      } else {
        setUpdateInfo(null);
        setUpdateStatus({
          kind: "ok",
          text: t("updater.upToDate", { version: res.currentVersion }),
        });
      }
    } catch (err) {
      setUpdateStatus({
        kind: "err",
        text: t("updater.checkFailed", { err: String(err) }),
      });
    } finally {
      setUpdateChecking(false);
    }
  };

  const openExternal = async (url: string) => {
    try {
      await openUrl(url);
    } catch {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const copyAppInfo = async () => {
    try {
      await navigator.clipboard.writeText(
        `DoLaToDo v${APP_VERSION}\nDevice: ${db.deviceId}`,
      );
      setCopiedAbout(true);
      setTimeout(() => setCopiedAbout(false), 1800);
    } catch {
      setMessage({ kind: "err", text: t("settings.copyAboutFailed") });
    }
  };

  const doExportJson = async () => {
    try {
      const path = await save({
        defaultPath: "DoLaToDo-backup.json",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      setBusy("export-json");
      await exportJson(path);
      setMessage({ kind: "ok", text: t("settings.exportedJson") });
    } catch (err) {
      setMessage({
        kind: "err",
        text: t("settings.exportFailed", { err: String(err) }),
      });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (activeTab !== "syncData") return;
    let alive = true;
    void api
      .listBackups()
      .then((list) => {
        if (alive) setLocalBackups(list);
      })
      .catch(() => {
        if (alive) setLocalBackups([]);
      });
    return () => {
      alive = false;
    };
  }, [activeTab]);

  const doRestoreBackup = (name: string) => {
    setBusy("restore-backup");
    void api
      .readBackup(name)
      .then((raw) => {
        const parsed = validateDB(JSON.parse(raw));
        const currentDb = useStore.getState().db;
        const plan = prepareBackupRestore(currentDb, normalizeDb(parsed));
        setBusy(null);
        confirmDelete({
          always: true,
          title: t("backup.restore"),
          message: t("backup.restoreConfirmDiff", {
            name,
            added: plan.diff.added,
            modified: plan.diff.modified,
            removed: plan.diff.removed,
          }),
          confirmLabel: t("backup.restore"),
          danger: false,
          onConfirm: () => {
            setBusy("restore-backup");
            void api
              .createPreRestoreSnapshot(useStore.getState().db)
              .then(() => {
                const latestPlan = prepareBackupRestore(
                  useStore.getState().db,
                  normalizeDb(parsed),
                );
                replaceDb(latestPlan.db);
                setMessage({ kind: "ok", text: t("backup.restored") });
                return api.listBackups().then((list) => setLocalBackups(list));
              })
              .catch((err) => {
                setMessage({
                  kind: "err",
                  text: t("settings.importFailed", { err: String(err) }),
                });
              })
              .finally(() => setBusy(null));
          },
        });
      })
      .catch((err) => {
        setBusy(null);
        setMessage({
          kind: "err",
          text: t("settings.importFailed", { err: String(err) }),
        });
      });
  };

  const doDeleteBackup = (name: string) => {
    confirmDelete({
      title: t("backup.delete"),
      message: t("backup.deleteConfirm", { name }),
      confirmLabel: t("backup.delete"),
      danger: true,
      onConfirm: () => {
        setBusy("delete-backup");
        void api
          .deleteBackup(name)
          .then(() => {
            setLocalBackups((prev) => prev.filter((item) => item.name !== name));
            setMessage({ kind: "ok", text: t("backup.deleted", { name }) });
          })
          .catch((err) => {
            setMessage({ kind: "err", text: String(err) });
          })
          .finally(() => setBusy(null));
      },
    });
  };

  const doClearBackups = () => {
    if (localBackups.length === 0) return;
    confirmDelete({
      title: t("backup.clearAll"),
      message: t("backup.clearAllConfirm", { count: localBackups.length }),
      confirmLabel: t("backup.clearAll"),
      danger: true,
      onConfirm: () => {
        setBusy("clear-backups");
        void api
          .clearBackups()
          .then((removed) => {
            setLocalBackups([]);
            setMessage({
              kind: "ok",
              text: t("backup.cleared", { count: removed }),
            });
          })
          .catch((err) => {
            setMessage({ kind: "err", text: String(err) });
          })
          .finally(() => setBusy(null));
      },
    });
  };

  const doImportJson = async () => {
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (typeof path !== "string") return;
      setBusy("import-json");
      await importJson(path);
      setMessage({ kind: "ok", text: t("settings.importedJson") });
    } catch (err) {
      setMessage({
        kind: "err",
        text: t("settings.importFailed", { err: String(err) }),
      });
    } finally {
      setBusy(null);
    }
  };

  const doExportCsv = async () => {
    try {
      const path = await save({
        defaultPath: "DoLaToDo.csv",
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (!path) return;
      setBusy("export-csv");
      await exportCsv(path);
      setMessage({ kind: "ok", text: t("settings.exportedCsv") });
    } catch (err) {
      setMessage({
        kind: "err",
        text: t("settings.exportFailed", { err: String(err) }),
      });
    } finally {
      setBusy(null);
    }
  };

  const runCsvImport = async (path: string, skipDuplicates: boolean) => {
    setBusy("import-csv");
    try {
      const count = await importCsv(path, { skipDuplicates });
      setMessage({ kind: "ok", text: t("settings.importedCsv", { count }) });
    } catch (err) {
      setMessage({
        kind: "err",
        text: t("settings.importFailed", { err: String(err) }),
      });
    } finally {
      setBusy(null);
    }
  };

  const doImportCsv = async () => {
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (typeof path !== "string") return;
      setBusy("import-csv");
      const { total, duplicates } = await previewCsvImport(path);
      if (total === 0) {
        setMessage({ kind: "err", text: t("csv.importEmpty") });
        return;
      }
      confirmDelete({
        always: true,
        title: t("csv.importTitle"),
        message:
          duplicates > 0
            ? t("csv.importDuplicates", { total, duplicates })
            : t("csv.importNew", { count: total }),
        confirmLabel: duplicates > 0 ? t("csv.skipDuplicates") : t("csv.import"),
        secondary:
          duplicates > 0
            ? { label: t("csv.importAll"), onClick: () => void runCsvImport(path, false) }
            : undefined,
        onConfirm: () => void runCsvImport(path, true),
      });
    } catch (err) {
      setMessage({
        kind: "err",
        text: t("settings.importFailed", { err: String(err) }),
      });
    } finally {
      setBusy(null);
    }
  };

  const cleanRemote = async (run: () => Promise<string | null>) => {
    setMessage(null);
    setBusy("clean-remote");
    try {
      const text = await run();
      if (text) setMessage({ kind: "ok", text });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMessage({ kind: "err", text: t("sync.cleanFailed", { msg }) });
    } finally {
      setBusy(null);
    }
  };

  const checkUnusedAttachments = () =>
    cleanRemote(async () => {
      const files = await scanRemoteAttachments();
      if (!files.length) return t("sync.cleanNone");
      confirmDelete({
        always: true,
        danger: true,
        title: t("sync.cleanConfirmTitle"),
        message: t("sync.cleanConfirm", {
          n: files.length,
          size: formatFileSize(files.reduce((sum, f) => sum + f.size, 0)),
        }),
        confirmLabel: t("common.delete"),
        onConfirm: () =>
          void cleanRemote(async () => {
            const n = await deleteRemoteAttachments(files.map((f) => f.relPath));
            const failed = files.length - n;
            return failed > 0
              ? t("sync.cleanPartial", { n, failed })
              : t("sync.cleanDone", { n });
          }),
      });
      return null;
    });

  const hasWebdav = Boolean(settings.webdavUrl && settings.webdavUser);
  const agentReadiness = getAgentBridgeReadiness(settings);
  const agentSummary =
    agentReadiness.status === "ready"
      ? t("agentGuide.statusReady")
      : agentReadiness.status === "encrypted_unsupported"
        ? t("agentGuide.statusEncrypted")
        : t("agentGuide.statusNeedSync");
  const syncSummary = sync.running
    ? t("settings.syncing")
    : sync.error
      ? t("settings.syncFailed", { err: sync.error })
      : hasWebdav
        ? settings.lastSyncAt
          ? t("settings.lastSync", {
              time: new Date(settings.lastSyncAt).toLocaleString(locale),
            })
          : t("settings.notSyncedYet")
        : t("settings.notConfigured");

  const weekStartOptions = getWeekStartOptions(locale);
  const purgeOptions = PURGE_DAY_PRESETS.includes(
    settings.autoPurgeCompletedDays as (typeof PURGE_DAY_PRESETS)[number],
  )
    ? [...PURGE_DAY_PRESETS]
    : [...PURGE_DAY_PRESETS, settings.autoPurgeCompletedDays].sort(
        (a, b) => a - b,
      );

  const activeNavItem =
    SETTINGS_NAV.find((item) => item.id === activeTab) ?? SETTINGS_NAV[0];

  return (
    <div className="settings-page">
      <button
        type="button"
        className="settings-modal-close"
        onClick={closeSettings}
        aria-label={t("common.close")}
        title={`${t("common.close")} (Esc)`}
      >
        <CloseIcon size={16} strokeWidth={1.8} />
      </button>
      <aside className="settings-sidebar" aria-label={t("settings.title")}>
        <div className="settings-sidebar-top">
          <h1 className="settings-page-title">{t("settings.title")}</h1>
        </div>

        <button
          type="button"
          className="settings-profile-card"
          onClick={startEditProfile}
          title={t("settings.editProfileShort")}
        >
          <span
            className={`settings-avatar ${avatarUrl ? "has-photo" : "has-logo"}`}
          >
            <img src={avatarUrl ?? assetUrl("logo.png")} alt="" />
          </span>
          <span className="settings-profile-info">
            <span className="settings-profile-name">{profile.name}</span>
            {profile.subtitle ? (
              <span className="settings-profile-sub">{profile.subtitle}</span>
            ) : null}
          </span>
        </button>

        <nav className="settings-nav" role="tablist" aria-orientation="vertical">
          {SETTINGS_NAV.map(({ id, labelKey, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`settings-nav-item ${active ? "active" : ""}`}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={16} strokeWidth={1.6} />
                <span>{t(labelKey)}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="settings-scroll">
        <div className="settings-content">
          <h2 className="settings-heading">{t(activeNavItem.labelKey)}</h2>

          {message ? (
            <div
              className={`status-line ${
                message.kind === "err" ? "error" : "info"
              }`}
            >
              {message.text}
            </div>
          ) : null}

          {activeTab === "general" ? (
            <>
              <SettingGroup title={t("settings.group.appearance")}>
                <SettingRow label={t("settings.section.theme")}>
                  <div
                    className="settings-segmented"
                    role="radiogroup"
                    aria-label={t("settings.section.theme")}
                  >
                    {THEME_OPTIONS.map((opt) => {
                      const selected = settings.theme === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`settings-seg-tab ${selected ? "active" : ""}`}
                          onClick={() => updateSettings({ theme: opt.value })}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("settings.glassBackdrop")}
                  description={t("settings.glassBackdropHint")}
                >
                  <div className="settings-swatch-row">
                    {BACKDROP_OPTIONS.map((opt) => {
                      const active = (settings.glassBackdrop ?? "mist") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`settings-swatch-btn ${active ? "active" : ""}`}
                          onClick={() => updateSettings({ glassBackdrop: opt.value })}
                        >
                          <span
                            className="settings-swatch-dot"
                            style={{ background: opt.swatch }}
                          />
                          <span>{t(opt.labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("settings.glassIntensity")}
                  description={t("settings.glassIntensityHint")}
                >
                  <div className="settings-segmented" role="radiogroup">
                    {GLASS_INTENSITY_OPTIONS.map((opt) => {
                      const selected =
                        (settings.glassIntensity ?? "balanced") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`settings-seg-tab ${selected ? "active" : ""}`}
                          onClick={() => updateSettings({ glassIntensity: opt.value })}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("settings.accentColor")}
                  description={t("settings.accentColorHint")}
                >
                  <div className="settings-swatch-row">
                    {ACCENT_OPTIONS.map((opt) => {
                      const active = (settings.accentColor ?? "sapphire") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`settings-swatch-btn ${active ? "active" : ""}`}
                          onClick={() => updateSettings({ accentColor: opt.value })}
                        >
                          <span
                            className="settings-swatch-dot"
                            style={{ background: opt.color }}
                          />
                          <span>{t(opt.labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("settings.fontSize")}
                  description={t("settings.fontSizeHint")}
                >
                  <div className="settings-segmented" role="radiogroup">
                    {FONT_SIZE_OPTIONS.map((opt) => {
                      const selected = (settings.fontSize ?? "medium") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`settings-seg-tab ${selected ? "active" : ""}`}
                          onClick={() => updateSettings({ fontSize: opt.value })}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("settings.uiDensity")}
                  description={t("settings.uiDensityHint")}
                >
                  <div className="settings-segmented" role="radiogroup">
                    {DENSITY_OPTIONS.map((opt) => {
                      const selected =
                        (settings.uiDensity ?? "comfortable") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`settings-seg-tab ${selected ? "active" : ""}`}
                          onClick={() => updateSettings({ uiDensity: opt.value })}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("language.label")}
                  htmlFor="language-select"
                >
                  <GlassSelect
                    id="language-select"
                    value={settings.language}
                    ariaLabel={t("language.label")}
                    options={LANGUAGE_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: t(opt.labelKey),
                    }))}
                    onChange={(v) =>
                      updateSettings({
                        language: v as LanguageSetting,
                      })
                    }
                  />
                </SettingRow>
                <SettingRow
                  label={t("weekStart.label")}
                  htmlFor="week-start-select"
                >
                  <GlassSelect
                    id="week-start-select"
                    value={String(settings.weekStartsOn)}
                    ariaLabel={t("weekStart.label")}
                    options={weekStartOptions.map((opt) => ({
                      value: String(opt.value),
                      label: opt.label,
                    }))}
                    onChange={(raw) => {
                      const next: WeekStartsOnSetting =
                        raw === "system"
                          ? "system"
                          : (Number(raw) as Exclude<
                              WeekStartsOnSetting,
                              "system"
                            >);
                      updateSettings({ weekStartsOn: next });
                    }}
                  />
                </SettingRow>
              </SettingGroup>

              <SettingGroup title={t("settings.group.taskBehavior")}>
                <SettingToggleRow
                  label={t("settings.addTasksOnTop")}
                  checked={settings.addTasksOnTop}
                  onChange={(checked) =>
                    updateSettings({ addTasksOnTop: checked })
                  }
                />
                <SettingToggleRow
                  label={t("settings.moveStarredToTop")}
                  checked={settings.moveStarredToTop}
                  onChange={(checked) =>
                    updateSettings({ moveStarredToTop: checked })
                  }
                />
                <SettingToggleRow
                  label={t("settings.playCompletionSound")}
                  checked={settings.playCompletionSound}
                  onChange={(checked) => {
                    updateSettings({ playCompletionSound: checked });
                    if (checked) playCompletionChime();
                  }}
                />
                <SettingToggleRow
                  label={t("settings.confirmBeforeDelete")}
                  checked={settings.confirmBeforeDelete}
                  onChange={(checked) =>
                    updateSettings({ confirmBeforeDelete: checked })
                  }
                />
                <SettingToggleRow
                  label={t("settings.recurrenceCatchUp")}
                  description={t("settings.recurrenceCatchUpHint")}
                  checked={settings.recurrenceCatchUp ?? false}
                  onChange={(checked) =>
                    updateSettings({ recurrenceCatchUp: checked })
                  }
                />
              </SettingGroup>

              <SettingGroup title={t("settings.group.windowStartup")}>
                <SettingRow
                  label={t("settings.closeBehavior")}
                  description={t("settings.closeBehaviorHint")}
                >
                  <div className="settings-segmented" role="radiogroup">
                    {CLOSE_BEHAVIOR_OPTIONS.map((opt) => {
                      const selected =
                        (settings.closeBehavior ?? "tray") === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`settings-seg-tab ${selected ? "active" : ""}`}
                          onClick={() => updateSettings({ closeBehavior: opt.value })}
                        >
                          {t(opt.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </SettingRow>
                <SettingRow
                  label={t("settings.startupView")}
                  description={t("settings.startupViewHint")}
                  htmlFor="startup-view-select"
                >
                  <GlassSelect
                    id="startup-view-select"
                    value={
                      settings.startupView === "calendar" ||
                      settings.startupView === "important" ||
                      settings.startupView === "tags" ||
                      settings.startupView === "last"
                        ? settings.startupView
                        : "all"
                    }
                    ariaLabel={t("settings.startupView")}
                    options={STARTUP_VIEW_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: t(opt.labelKey),
                    }))}
                    onChange={(v) =>
                      updateSettings({
                        startupView: v as StartupViewMode,
                      })
                    }
                  />
                </SettingRow>
                <SettingToggleRow
                  label={t("settings.startMinimized")}
                  description={t("settings.startMinimizedHint")}
                  checked={Boolean(settings.startMinimized)}
                  onChange={(checked) =>
                    updateSettings({ startMinimized: checked })
                  }
                />
                <SettingToggleRow
                  label={t("settings.autostartSystem")}
                  checked={autostart}
                  onChange={(checked) => void toggleAutostart(checked)}
                />
              </SettingGroup>
            </>
          ) : null}

          {activeTab === "views" ? (
            <>
              <SettingGroup title={t("settings.section.smartLists")}>
                {SMART_LIST_SETTINGS.map(({ id, labelKey, Icon, color }) => {
                  const checked = settings.smartListVisibility?.[id] !== false;
                  const label = t(labelKey);
                  return (
                    <SettingRow
                      key={id}
                      label={label}
                      icon={
                        <span style={{ color, display: "inline-flex" }}>
                          <Icon size={16} strokeWidth={1.5} />
                        </span>
                      }
                    >
                      <ToggleSwitch
                        checked={checked}
                        ariaLabel={t("settings.smartListToggleAria", { label })}
                        onChange={(next) => toggleSmartList(id, next)}
                      />
                    </SettingRow>
                  );
                })}
                <SettingToggleRow
                  label={t("settings.autoHideEmptySmartLists")}
                  checked={settings.autoHideEmptySmartLists}
                  onChange={(checked) =>
                    updateSettings({ autoHideEmptySmartLists: checked })
                  }
                />
              </SettingGroup>

              <SettingGroup title={t("settings.group.myDayRules")}>
                <SettingToggleRow
                  label={t("settings.showDueTodayInMyDay")}
                  checked={settings.showDueTodayInMyDay}
                  onChange={(checked) =>
                    updateSettings({ showDueTodayInMyDay: checked })
                  }
                />
                <SettingToggleRow
                  label={t("settings.showOverdueInMyDay")}
                  checked={settings.showOverdueInMyDay}
                  onChange={(checked) =>
                    updateSettings({ showOverdueInMyDay: checked })
                  }
                />
                <SettingRow
                  label={t("settings.myDayRollover")}
                  htmlFor="myday-rollover-select"
                >
                  <GlassSelect
                    id="myday-rollover-select"
                    value={settings.myDayRollover}
                    ariaLabel={t("settings.myDayRollover")}
                    options={[
                      { value: "off", label: t("settings.myDayRolloverOff") },
                      { value: "prompt", label: t("settings.myDayRolloverPrompt") },
                      { value: "auto", label: t("settings.myDayRolloverAuto") },
                    ]}
                    onChange={(v) =>
                      updateSettings({
                        myDayRollover: v as MyDayRolloverMode,
                      })
                    }
                  />
                </SettingRow>
              </SettingGroup>
            </>
          ) : null}

          {activeTab === "widget" ? (
            <>
              <SettingGroup>
                <SettingToggleRow
                  label={t("settings.desktopWidget")}
                  checked={widgetPrefs.enabled}
                  onChange={(checked) => updateWidgetPrefs({ enabled: checked })}
                />
              </SettingGroup>

              {widgetPrefs.enabled ? (
                <SettingGroup>
                  <SettingRow
                    label={t("widget.layer")}
                    htmlFor="widget-pin-select"
                  >
                    <GlassSelect
                      id="widget-pin-select"
                      value={widgetPrefs.pinMode}
                      ariaLabel={t("widget.layer")}
                      options={[
                        { value: "normal", label: t("widget.pinNormalShort") },
                        { value: "top", label: t("widget.pinTopShort") },
                        { value: "bottom", label: t("widget.pinBottomShort") },
                      ]}
                      onChange={(v) =>
                        updateWidgetPrefs({
                          pinMode: v as DesktopWidgetPinMode,
                        })
                      }
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("widget.size")}
                    htmlFor="widget-size-select"
                  >
                    <GlassSelect
                      id="widget-size-select"
                      value={widgetPrefs.sizePreset}
                      ariaLabel={t("widget.size")}
                      options={[
                        { value: "compact", label: t("widget.sizeCompact") },
                        { value: "standard", label: t("widget.sizeStandard") },
                        { value: "large", label: t("widget.sizeLarge") },
                        { value: "custom", label: t("widget.sizeCustom") },
                      ]}
                      onChange={(v) =>
                        updateWidgetPrefs({
                          sizePreset: v as DesktopWidgetSizePreset,
                        })
                      }
                    />
                  </SettingRow>
                  <SettingRow
                    label={t("widget.theme")}
                    htmlFor="widget-theme-select"
                  >
                    <GlassSelect
                      id="widget-theme-select"
                      value={widgetPrefs.themeMode}
                      ariaLabel={t("widget.theme")}
                      options={[
                        { value: "follow", label: t("widget.themeFollow") },
                        { value: "light", label: t("widget.themeLight") },
                        { value: "dark", label: t("widget.themeDark") },
                      ]}
                      onChange={(v) =>
                        updateWidgetPrefs({
                          themeMode: v as DesktopWidgetThemeMode,
                        })
                      }
                    />
                  </SettingRow>
                  <SettingToggleRow
                    label={t("widget.showCompleted")}
                    checked={widgetPrefs.showCompleted}
                    onChange={(checked) =>
                      updateWidgetPrefs({ showCompleted: checked })
                    }
                  />
                  <SettingToggleRow
                    label={t("widget.clickThrough")}
                    description={t("widget.clickThroughHint")}
                    checked={widgetPrefs.clickThrough}
                    onChange={(checked) =>
                      updateWidgetPrefs({ clickThrough: checked })
                    }
                  />
                </SettingGroup>
              ) : null}
            </>
          ) : null}

          {activeTab === "notifications" ? (
            <SettingGroup>
              <SettingToggleRow
                label={t("date.reminder")}
                checked={settings.reminderEnabled}
                onChange={(checked) =>
                  updateSettings({ reminderEnabled: checked })
                }
              />
              {IS_MACOS ? (
                <SettingRow
                  label={t("notifications.badgeLabel")}
                  htmlFor="app-badge-select"
                >
                  <GlassSelect
                    id="app-badge-select"
                    value={settings.appBadgeMode}
                    ariaLabel={t("notifications.badgeLabel")}
                    options={APP_BADGE_OPTIONS.map((opt) => ({
                      value: opt.value,
                      label: t(opt.labelKey),
                    }))}
                    onChange={(v) =>
                      updateSettings({
                        appBadgeMode: v as AppBadgeMode,
                      })
                    }
                  />
                </SettingRow>
              ) : null}
            </SettingGroup>
          ) : null}

          {activeTab === "syncData" ? (
            <>
              <SettingGroup title={t("settings.group.sync")}>
                <div
                  className="settings-row clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => openDialog("sync")}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDialog("sync");
                    }
                  }}
                >
                  <span className="settings-row-icon">
                    <CloudIcon size={16} strokeWidth={1.5} />
                  </span>
                  <div className="settings-row-text">
                    <div className="settings-row-title">{t("sync.title")}</div>
                    <div
                      className={`settings-row-desc ${sync.error ? "error" : ""}`}
                    >
                      {syncSummary}
                    </div>
                  </div>
                  <div className="settings-row-control">
                    {hasWebdav ? (
                      <button
                        type="button"
                        className="settings-chip-btn primary"
                        disabled={sync.running}
                        onClick={(e) => {
                          e.stopPropagation();
                          void syncNow();
                        }}
                      >
                        {sync.running
                          ? t("settings.syncingShort")
                          : t("settings.syncNowShort")}
                      </button>
                    ) : null}
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </div>
                </div>

                {hasWebdav ? (
                  <SettingRow
                    icon={<TrashIcon size={16} strokeWidth={1.5} />}
                    label={t("sync.cleanTitle")}
                    description={t("sync.cleanDesc")}
                  >
                    <button
                      type="button"
                      className="settings-chip-btn"
                      disabled={busy !== null || sync.running}
                      onClick={() => void checkUnusedAttachments()}
                    >
                      {t(busy === "clean-remote" ? "sync.cleanChecking" : "sync.cleanAction")}
                    </button>
                  </SettingRow>
                ) : null}

                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => openDialog("agent")}
                >
                  <span className="settings-row-icon">
                    <BotIcon size={16} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {t("agentGuide.title")}
                    </span>
                    <span
                      className={`settings-row-desc ${
                        agentReadiness.status === "encrypted_unsupported"
                          ? "error"
                          : ""
                      }`}
                    >
                      {agentSummary}
                    </span>
                  </span>
                  <span className="settings-row-control">
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </span>
                </button>

                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => openDialog("migration")}
                >
                  <span className="settings-row-icon">
                    <RefreshIcon size={16} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {t("settings.migration")}
                    </span>
                  </span>
                  <span className="settings-row-control">
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </span>
                </button>
              </SettingGroup>

              <SettingGroup title={t("backup.centerTitle")}>
                <SettingRow
                  label={t("backup.exportLocal")}
                  icon={<DownloadIcon size={16} strokeWidth={1.5} />}
                >
                  <button
                    type="button"
                    className="settings-chip-btn"
                    disabled={busy !== null}
                    onClick={() => void doExportJson()}
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    className="settings-chip-btn"
                    disabled={busy !== null}
                    onClick={() => void doExportCsv()}
                  >
                    CSV
                  </button>
                </SettingRow>

                <SettingRow
                  label={t("backup.importLocal")}
                  description={t("backup.importMergeHint")}
                  icon={<UploadIcon size={16} strokeWidth={1.5} />}
                >
                  <button
                    type="button"
                    className="settings-chip-btn"
                    disabled={busy !== null}
                    onClick={() => void doImportJson()}
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    className="settings-chip-btn"
                    disabled={busy !== null}
                    onClick={() => void doImportCsv()}
                  >
                    CSV
                  </button>
                </SettingRow>

                <div className="backup-auto-section">
                  <div className="backup-auto-head">
                    <span>
                      {t("backup.autoTitle")}
                      {localBackups.length > 0 ? ` (${localBackups.length})` : ""}
                    </span>
                    {localBackups.length > 0 ? (
                      <button
                        type="button"
                        className="settings-chip-btn danger"
                        disabled={busy !== null}
                        onClick={doClearBackups}
                      >
                        {t("backup.clearAll")}
                      </button>
                    ) : null}
                  </div>
                  {localBackups.length === 0 ? (
                    <div className="backup-auto-empty">{t("backup.autoEmpty")}</div>
                  ) : (
                    <div className="backup-list">
                      {localBackups.map((item) => (
                        <div key={item.name} className="backup-item">
                          <div className="backup-item-info">
                            <span className="backup-item-name">{item.name}</span>
                            <span className="backup-item-size">
                              {(item.size / 1024).toFixed(1)} KB
                            </span>
                          </div>
                          <div className="backup-item-actions">
                            <button
                              type="button"
                              className="settings-chip-btn"
                              disabled={busy !== null}
                              onClick={() => doRestoreBackup(item.name)}
                            >
                              {t("backup.restore")}
                            </button>
                            <button
                              type="button"
                              className="settings-chip-btn danger"
                              disabled={busy !== null}
                              onClick={() => doDeleteBackup(item.name)}
                            >
                              {t("backup.delete")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <SettingRow
                  label={t("settings.autoPurge")}
                  icon={<ClockIcon size={16} strokeWidth={1.5} />}
                  htmlFor="purge-days-select"
                >
                  <GlassSelect
                    id="purge-days-select"
                    value={String(settings.autoPurgeCompletedDays)}
                    ariaLabel={t("settings.autoPurge")}
                    options={purgeOptions.map((days) => ({
                      value: String(days),
                      label:
                        days === 0
                          ? t("common.off")
                          : t("settings.autoPurgeDays", { days }),
                    }))}
                    onChange={(v) =>
                      updateSettings({
                        autoPurgeCompletedDays: Math.max(0, Number(v) || 0),
                      })
                    }
                  />
                </SettingRow>

                {dataDirStatus.state === "ready" ? (
                  <button
                    type="button"
                    className="settings-row clickable"
                    title={dataDirStatus.path}
                    onClick={() => void copyDataDir()}
                  >
                    <span className="settings-row-icon">
                      <FolderIcon size={16} strokeWidth={1.5} />
                    </span>
                    <span className="settings-row-text">
                      <span className="settings-row-title">
                        {t("settings.dataDirShort")}
                      </span>
                      <span className="settings-row-desc mono">
                        {copiedPath
                          ? t("settings.copiedPath")
                          : dataDirStatus.path}
                      </span>
                    </span>
                    <span className="settings-row-control">
                      <CopyIcon
                        size={14}
                        strokeWidth={1.5}
                        className="settings-action-chevron"
                      />
                    </span>
                  </button>
                ) : dataDirStatus.state === "unavailable" ? (
                  <SettingRow
                    label={t("settings.dataDirShort")}
                    description={t("settings.browserStorage")}
                    icon={<FolderIcon size={16} strokeWidth={1.5} />}
                  />
                ) : null}
              </SettingGroup>
            </>
          ) : null}

          {activeTab === "shortcuts" ? (
            <SettingGroup>
              {SHORTCUTS.map(({ keys, labelKey }) => (
                <SettingRow key={keys} label={t(labelKey)}>
                  <kbd className="shortcut-keys">{keys}</kbd>
                </SettingRow>
              ))}
            </SettingGroup>
          ) : null}

          {activeTab === "about" ? (
            <>
              <SettingGroup>
                <div className="settings-about-row">
                  <div className="settings-about-logo">
                    <img src={assetUrl("logo.png")} alt="" />
                  </div>
                  <div className="settings-about-heading">
                    <div className="settings-about-name">DoLaToDo</div>
                    <div className="settings-about-sub">
                      {t("settings.aboutVersion", { version: APP_VERSION })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn small settings-about-check-btn"
                    disabled={updateChecking}
                    onClick={() => void handleCheckUpdate()}
                  >
                    <RefreshIcon
                      size={13}
                      className={updateChecking ? "spin" : undefined}
                    />
                    <span>
                      {updateChecking
                        ? t("updater.checking")
                        : t("settings.checkUpdate")}
                    </span>
                  </button>
                </div>

                {updateStatus ? (
                  <div
                    className={`settings-update-status-row ${updateStatus.kind}`}
                  >
                    <span>{updateStatus.text}</span>
                    {updateStatus.kind === "available" && updateInfo ? (
                      <button
                        type="button"
                        className="btn small primary"
                        onClick={() => setUpdateDialogOpen(true)}
                      >
                        {t("updater.viewUpdate")}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                <SettingToggleRow
                  label={t("settings.autoCheckUpdates")}
                  checked={settings.autoCheckUpdates}
                  onChange={(v) => updateSettings({ autoCheckUpdates: v })}
                />
              </SettingGroup>

              <SettingGroup title={t("settings.group.links")}>
                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => void openExternal(REPO_URL)}
                >
                  <span className="settings-row-icon">
                    <OpenIcon size={15} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {t("settings.githubRepo")}
                    </span>
                  </span>
                  <span className="settings-row-control">
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </span>
                </button>
                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => void openExternal(CHANGELOG_URL)}
                >
                  <span className="settings-row-icon">
                    <SparklesIcon size={15} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {t("settings.changelog")}
                    </span>
                  </span>
                  <span className="settings-row-control">
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </span>
                </button>
                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => void openExternal(BUG_REPORT_URL)}
                >
                  <span className="settings-row-icon">
                    <InfoIcon size={15} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {t("settings.bugReport")}
                    </span>
                  </span>
                  <span className="settings-row-control">
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </span>
                </button>
                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => void openExternal(FEATURE_REQUEST_URL)}
                >
                  <span className="settings-row-icon">
                    <LightbulbIcon size={15} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {t("settings.featureRequest")}
                    </span>
                  </span>
                  <span className="settings-row-control">
                    <ChevronRightIcon
                      size={16}
                      strokeWidth={1.5}
                      className="settings-action-chevron"
                    />
                  </span>
                </button>
                <button
                  type="button"
                  className="settings-row clickable"
                  onClick={() => void copyAppInfo()}
                >
                  <span className="settings-row-icon">
                    <CopyIcon size={15} strokeWidth={1.5} />
                  </span>
                  <span className="settings-row-text">
                    <span className="settings-row-title">
                      {copiedAbout
                        ? t("settings.copied")
                        : t("settings.copyVersionInfo")}
                    </span>
                  </span>
                </button>
              </SettingGroup>

              {starBannerVisible ? (
                <div className="settings-star-banner">
                  <StarFilledIcon size={16} className="settings-star-icon" />
                  <span className="settings-star-text">
                    {t("settings.starBanner")}
                  </span>
                  <button
                    type="button"
                    className="btn small settings-star-cta"
                    onClick={() => void openExternal(REPO_URL)}
                  >
                    <OpenIcon size={13} />
                    <span>{t("settings.starCta")}</span>
                  </button>
                  <button
                    type="button"
                    className="settings-star-close"
                    onClick={() => setStarBannerVisible(false)}
                    aria-label={t("settings.closeNotice")}
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {editingProfile ? (
        <Modal
          title={t("settings.editProfileShort")}
          narrow
          onClose={() => setEditingProfile(false)}
          footer={
            <>
              <span className="spacer" />
              <button
                type="button"
                className="btn"
                onClick={() => setEditingProfile(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={saveProfile}
              >
                {t("common.save")}
              </button>
            </>
          }
        >
          <div className="profile-modal-avatar-box">
            <button
              type="button"
              className={`profile-modal-avatar ${avatarUrl ? "has-photo" : "has-logo"}`}
              onClick={() => void pickAvatar()}
              title={t("settings.changeAvatar")}
              aria-label={t("settings.changeAvatar")}
            >
              <img src={avatarUrl ?? assetUrl("logo.png")} alt="" />
              <span className="profile-modal-avatar-badge" aria-hidden>
                <EditIcon size={12} strokeWidth={2} />
              </span>
            </button>
            {hasCustomAvatar ? (
              <button
                type="button"
                className="profile-modal-reset"
                onClick={clearAvatar}
              >
                {t("settings.resetAvatar")}
              </button>
            ) : null}
          </div>
          <div
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                saveProfile();
              }
            }}
          >
            <div className="form-row">
              <label htmlFor="profile-subtitle-input">
                {t("settings.subtitle")}
              </label>
              <input
                id="profile-subtitle-input"
                type="text"
                autoFocus
                value={subtitleDraft}
                placeholder={
                  settings.webdavUser
                    ? t("settings.subtitleDefaultUser", {
                        user: settings.webdavUser,
                      })
                    : t("settings.subtitleBlank")
                }
                onChange={(e) => setSubtitleDraft(e.target.value)}
              />
            </div>
          </div>
        </Modal>
      ) : null}
      {updateDialogOpen && updateInfo ? (
        <UpdateDialog
          info={updateInfo}
          onClose={() => setUpdateDialogOpen(false)}
        />
      ) : null}
    </div>
  );
}

function SettingGroup({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="settings-group">
      {title ? <h3 className="settings-group-title">{title}</h3> : null}
      <div className="settings-card-list">{children}</div>
    </section>
  );
}

function SettingRow({
  label,
  description,
  icon,
  htmlFor,
  children,
}: {
  label: string;
  description?: string;
  icon?: ReactNode;
  htmlFor?: string;
  children?: ReactNode;
}) {
  return (
    <div className="settings-row">
      {icon ? <span className="settings-row-icon">{icon}</span> : null}
      <div className="settings-row-text">
        {htmlFor ? (
          <label className="settings-row-title" htmlFor={htmlFor}>
            {label}
          </label>
        ) : (
          <div className="settings-row-title">{label}</div>
        )}
        {description ? (
          <div className="settings-row-desc">{description}</div>
        ) : null}
      </div>
      {children ? <div className="settings-row-control">{children}</div> : null}
    </div>
  );
}

function SettingToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <SettingRow label={label} description={description}>
      <ToggleSwitch checked={checked} ariaLabel={label} onChange={onChange} />
    </SettingRow>
  );
}
