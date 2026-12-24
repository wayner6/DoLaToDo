import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { emitTo, listen } from "@tauri-apps/api/event";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { useStore } from "./store/useStore";
import { api } from "./adapter/api";
import { applyDesktopSystemLocale, useI18n } from "./hooks/useI18n";
import {
  computeAppBadgeCount,
  createLogger,
  DESKTOP_WIDGET_SIZE_PRESETS,
  displayListName,
  formatLogError,
  formatTaskScheduleLabel,
  isEventTask,
  isVersionSkipped,
  matchDesktopWidgetSizePreset,
  normalizeDesktopWidgetSettings,
  resolveStartupView,
  resolveTaskReminderTimestamps,
  resolveUpdateMirrorUrl,
  shouldAutoCheckUpdate,
  t as coreT,
  validateDB,
} from "@macrohard-todo/core";
import {
  TRAY_EVENT_TOGGLE_CLICKTHROUGH,
  TRAY_EVENT_TOGGLE_WIDGET,
  WIDGET_EVENT_ACTION,
  WIDGET_EVENT_BOUNDS,
  WIDGET_EVENT_CLOSED,
  WIDGET_EVENT_REQUEST_STATE,
  WIDGET_EVENT_STATE,
  parseWidgetViewKey,
  type WidgetActionPayload,
  type WidgetBoundsPayload,
  type WidgetStatePayload,
} from "./components/widget/widgetProtocol";
import { Sidebar } from "./components/layout/Sidebar";
import { MainPane } from "./components/layout/MainPane";
import { TitleBar } from "./components/layout/TitleBar";
import { TaskDetail } from "./components/task/TaskDetail";
import { SettingsPage } from "./components/settings/SettingsPage";
import { ConfirmDialog } from "./components/dialogs/ConfirmDialog";
import { UndoToast } from "./components/ui/UndoToast";
import { focusTaskRow } from "./utils/rowFocus";
import { SyncDialog } from "./components/dialogs/SyncDialog";
import { AgentBridgeDialog } from "./components/dialogs/AgentBridgeDialog";
import { MigrationWizard } from "./components/dialogs/MigrationWizard";
import { UpdateDialog } from "./components/dialogs/UpdateDialog";
import {
  CloseSmallIcon,
  DownloadIcon,
  MenuIcon,
  WarningIcon,
} from "./components/ui/icons";
import { assetUrl } from "./theme/themes";
import {
  checkForDesktopUpdate,
  type DesktopUpdateCheckResult,
} from "./utils/updater";

const updaterLog = createLogger("desktop.updater");
const runtimeLog = createLogger("desktop.runtime");

const notified = new Set<string>();
const NARROW_QUERY = "(max-width: 760px)";
const SIDEBAR_RAIL_WIDTH = 44;

export default function App() {
  const ready = useStore((s) => s.ready);
  const db = useStore((s) => s.db);
  const settingsOpen = useStore((s) => s.settingsOpen);
  const closeSettings = useStore((s) => s.closeSettings);
  const dialog = useStore((s) => s.dialog);
  const view = useStore((s) => s.view);
  const selectedTaskId = useStore((s) => s.selectedTaskId);
  const loadWarning = useStore((s) => s.loadWarning);
  const loadError = useStore((s) => s.loadError);
  const retryInit = useStore((s) => s.retryInit);
  const recoverFromBackup = useStore((s) => s.recoverFromBackup);
  const updateSettings = useStore((s) => s.updateSettings);
  const { locale, t } = useI18n();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const [warningDismissed, setWarningDismissed] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryErr, setRecoveryErr] = useState<string | null>(null);
  const [pendingRecoveryBackup, setPendingRecoveryBackup] = useState<{
    name: string;
    date: string;
    parsed: ReturnType<typeof validateDB>;
  } | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [availableUpdate, setAvailableUpdate] =
    useState<DesktopUpdateCheckResult | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);

  const savedSidebarWidth = db.settings.sidebarWidth;
  const [sidebarWidth, setSidebarWidth] = useState(savedSidebarWidth ?? 240);
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const sidebarCollapsed = !narrow && (db.settings.sidebarCollapsed ?? false);
  const resizeDrag = useRef<{ startX: number; startWidth: number } | null>(
    null,
  );

  const clampSidebarWidth = (value: number) =>
    Math.min(420, Math.max(200, Math.round(value)));

  useEffect(() => {
    if (typeof savedSidebarWidth === "number") {
      setSidebarWidth(savedSidebarWidth);
    }
  }, [savedSidebarWidth]);

  const startSidebarResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    resizeDrag.current = { startX: event.clientX, startWidth: sidebarWidth };
    setSidebarResizing(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (e: PointerEvent) => {
      if (!resizeDrag.current) return;
      setSidebarWidth(
        clampSidebarWidth(
          resizeDrag.current.startWidth +
            e.clientX -
            resizeDrag.current.startX,
        ),
      );
    };
    const cleanup = () => {
      resizeDrag.current = null;
      setSidebarResizing(false);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cleanup);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    const onUp = (e: PointerEvent) => {
      const drag = resizeDrag.current;
      if (drag) {
        const width = clampSidebarWidth(
          drag.startWidth + e.clientX - drag.startX,
        );
        setSidebarWidth(width);
        updateSettings({ sidebarWidth: width });
      }
      cleanup();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cleanup);
  };

  const resetSidebarWidth = () => {
    setSidebarWidth(240);
    updateSettings({ sidebarWidth: 240 });
  };

  useEffect(() => {
    void (async () => {
      try {
        const osLocale = await api.getSystemLocale();
        applyDesktopSystemLocale(osLocale);
      } catch {
        /* 浏览器预览模式 */
      }
      await useStore.getState().init();
    })();
  }, []);

  // 同步文档 lang 与系统托盘/Rust 后端语言
  useEffect(() => {
    document.documentElement.lang = locale;
    void api.setTrayLanguage(locale).catch(() => {
      /* 浏览器预览模式 */
    });
  }, [locale]);

  // 窄窗口：侧栏收起为抽屉
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const apply = () => {
      setNarrow(mq.matches);
      if (!mq.matches) setSidebarOpen(false);
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  const startupAppliedRef = useRef(false);

  // 外观偏好实时同步到根元素（画布氛围色、通透度、密度、强调色、字号）
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.backdrop = db.settings.glassBackdrop ?? "mist";
    root.dataset.glass = db.settings.glassIntensity ?? "balanced";
    root.dataset.density = db.settings.uiDensity ?? "comfortable";
    root.dataset.accent = db.settings.accentColor ?? "sapphire";
    root.dataset.fontSize = db.settings.fontSize ?? "medium";
  }, [
    db.settings.glassBackdrop,
    db.settings.glassIntensity,
    db.settings.uiDensity,
    db.settings.accentColor,
    db.settings.fontSize,
  ]);

  // 同步窗口关闭行为（缩到托盘 vs 直接退出）到 Rust 后端
  useEffect(() => {
    if (!ready) return;
    void api
      .setCloseBehavior(db.settings.closeBehavior === "quit")
      .catch((err) => {
        runtimeLog.debug("setCloseBehavior failed", {
          error: formatLogError(err),
        });
      });
  }, [ready, db.settings.closeBehavior]);

  // 启动习惯：默认打开页面 + 启动静默缩到托盘
  useEffect(() => {
    if (!ready || startupAppliedRef.current) return;
    startupAppliedRef.current = true;
    const st = useStore.getState();
    st.setView(resolveStartupView(st.db));
    if (st.db.settings.startMinimized) {
      void api.hideMainWindow().catch((err) => {
        runtimeLog.debug("hideMainWindow on startup failed", {
          error: formatLogError(err),
        });
      });
    }
  }, [ready]);

  // 切换视图后收起抽屉，并在启用「记住上次页面」时持久化 lastViewKey
  useEffect(() => {
    setSidebarOpen(false);
    if (!ready) return;
    const key =
      view.type === "smart" ? `smart:${view.id}` : `list:${view.id}`;
    const st = useStore.getState();
    if (
      st.db.settings.startupView === "last" &&
      st.db.settings.lastViewKey !== key
    ) {
      st.updateSettings({ lastViewKey: key });
    }
  }, [view, ready]);

  // 主题
  useEffect(() => {
    const theme = db.settings.theme;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      const resolvedTheme = dark ? "dark" : "light";
      document.documentElement.dataset.theme = resolvedTheme;
      void api.setTitleBarTheme(dark).catch((err) => {
        runtimeLog.debug("setTitleBarTheme failed", {
          error: formatLogError(err),
        });
      });
      const st = useStore.getState();
      if (st.ready && st.db.settings.desktopWidget?.enabled) {
        const payload: WidgetStatePayload = {
          db: st.db,
          resolvedTheme,
          locale: localeRef.current,
        };
        void emitTo("widget", WIDGET_EVENT_STATE, payload).catch((err) => {
          runtimeLog.debug("emit theme update to widget failed", {
            error: formatLogError(err),
          });
        });
      }
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [db.settings.theme]);

  // 全局快捷键 -> 聚焦快速添加；托盘退出前刷新防抖落盘
  useEffect(() => {
    let active = true;
    const unlisteners: (() => void)[] = [];
    const register = (p: Promise<() => void>) => {
      void p
        .then((fn) => {
          if (!active) {
            fn();
            return;
          }
          unlisteners.push(fn);
        })
        .catch((err) => {
          runtimeLog.debug("register window listener skipped", {
            error: formatLogError(err),
          });
        });
    };
    register(
      listen("global-quick-add", () => {
        useStore.getState().focusQuickAdd();
      }),
    );
    register(
      listen("app:before-quit", async () => {
        try {
          const st = useStore.getState();
          await st.flushSave();
          if (st.syncPending) {
            await st.flushSync(4000);
            await st.flushSave();
          }
        } catch (err) {
          runtimeLog.warn("flushSave before quit failed", {
            error: formatLogError(err),
          });
        } finally {
          void api.confirmQuit().catch((err) => {
            runtimeLog.debug("confirmQuit failed", {
              error: formatLogError(err),
            });
          });
        }
      }),
    );
    return () => {
      active = false;
      for (const un of unlisteners) un();
    };
  }, []);

  // 禁用浏览器原生右键菜单（保留输入框与已选文本的复制/粘贴体验）
  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (window.getSelection()?.toString().trim()) return;
      e.preventDefault();
    };
    window.addEventListener("contextmenu", onContextMenu);
    return () => window.removeEventListener("contextmenu", onContextMenu);
  }, []);

  // 应用内快捷键
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        useStore.getState().focusQuickAdd();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        useStore.getState().openSettings();
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "f") {
        const st = useStore.getState();
        if (st.settingsOpen || st.dialog || st.confirm) return;
        e.preventDefault();
        if (narrow) setSidebarOpen(true);
        else if (st.db.settings.sidebarCollapsed) {
          st.updateSettings({ sidebarCollapsed: false });
        }
        const focusSearch = () => {
          const input = document.querySelector<HTMLInputElement>(".sidebar-search input");
          input?.focus();
          input?.select();
          return Boolean(input);
        };
        // 侧栏收起时输入框还没渲染，等下一帧
        if (!focusSearch()) requestAnimationFrame(focusSearch);
        return;
      }
      if (e.key === "Escape") {
        const st = useStore.getState();
        if (
          st.dialog ||
          st.confirm ||
          document.querySelector('[role="dialog"][aria-modal="true"]')
        ) {
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
        if (st.settingsOpen) {
          st.closeSettings();
          return;
        }
        st.selectTask(null);
        return;
      }

      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target?.closest('input, textarea, select, [contenteditable="true"]'),
      );
      if (inEditable) return;

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "z"
      ) {
        const st = useStore.getState();
        if (st.settingsOpen || st.dialog || st.confirm) return;
        e.preventDefault();
        st.undoLast();
        return;
      }

      if (!narrow && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        const st = useStore.getState();
        st.updateSettings({
          sidebarCollapsed: !(st.db.settings.sidebarCollapsed ?? false),
        });
        return;
      }

      const st = useStore.getState();
      if (
        st.settingsOpen ||
        st.dialog ||
        st.confirm ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }
      if (
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        (!document.activeElement || document.activeElement === document.body)
      ) {
        if (focusTaskRow(st.selectedTaskId)) e.preventDefault();
        return;
      }
      const focusedId =
        document.activeElement?.closest<HTMLElement>("[data-task-id]")?.dataset.taskId;
      const targetId = focusedId ?? st.selectedTaskId;
      const task = st.db.tasks.find((t) => t.id === targetId && !t.deletedAt);
      if (!task) return;

      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === "d") {
        e.preventDefault();
        st.toggleComplete(task.id);
      } else if (e.key === "Delete") {
        e.preventDefault();
        const taskIsEvent = isEventTask(task);
        st.confirmDelete({
          title: coreT(
            taskIsEvent ? "event.deleteConfirmTitle" : "task.deleteConfirmTitle",
          ),
          message: coreT(
            taskIsEvent
              ? "event.deleteConfirmMessage"
              : "task.deleteConfirmMessage",
            { title: task.title },
          ),
          confirmLabel: coreT("common.delete"),
          danger: true,
          onConfirm: () => st.deleteTask(task.id),
        });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen, narrow]);

  // 提醒
  useEffect(() => {
    if (!ready) return;
    let permissionOk = false;
    let cancelled = false;

    const check = () => {
      const st = useStore.getState();
      if (!st.db.settings.reminderEnabled) return;
      const now = Date.now();
      for (const task of st.db.tasks) {
        if (task.deletedAt || (!isEventTask(task) && task.completed)) continue;
        const stamps = resolveTaskReminderTimestamps(task);
        if (stamps.length === 0) continue;
        for (const stamp of stamps) {
          const key = `${task.id}@${stamp}`;
          if (stamp <= now - 10 * 60 * 1000) {
            notified.add(key);
            continue;
          }
          if (stamp <= now && !notified.has(key)) {
            notified.add(key);
            const list = st.db.lists.find(
              (l) => l.id === task.listId && !l.deletedAt,
            );
            const listName = displayListName(
              list ?? { id: task.listId, name: "" },
              locale,
            );
            const schedule = formatTaskScheduleLabel(task, locale);
            const body = schedule ? `${listName} · ${schedule}` : listName;
            try {
              sendNotification({ title: task.title, body });
            } catch (err) {
              runtimeLog.warn("sendNotification failed", {
                taskId: task.id,
                error: formatLogError(err),
              });
            }
          }
        }
      }
    };

    (async () => {
      try {
        let granted = await isPermissionGranted();
        if (!granted) granted = (await requestPermission()) === "granted";
        permissionOk = granted;
      } catch {
        permissionOk = false;
      }
      if (!cancelled && permissionOk) check();
    })();

    const timer = setInterval(() => {
      if (permissionOk) check();
    }, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [ready, locale]);

  // 跨天或窗口恢复可见时检查「我的一天」未完成顺延（不依赖 db，避免写回循环）
  useEffect(() => {
    if (!ready) return;
    const checkRollover = () => {
      useStore.getState().checkMyDayRollover();
    };
    const onVis = () => {
      if (document.visibilityState === "visible") checkRollover();
    };
    document.addEventListener("visibilitychange", onVis);
    const rolloverTimer = setInterval(checkRollover, 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      clearInterval(rolloverTimer);
    };
  }, [ready]);

  // PC 桌面悬浮小组件：主窗口作为唯一写者，统一协调打开/关闭/状态广播/动作执行
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const unlisteners: (() => void)[] = [];
    let boundsTimer: ReturnType<typeof setTimeout> | null = null;

    const getResolvedTheme = (): "light" | "dark" =>
      document.documentElement.dataset.theme === "dark" ? "dark" : "light";

    const pushStateToWidget = () => {
      const st = useStore.getState();
      const payload: WidgetStatePayload = {
        db: st.db,
        resolvedTheme: getResolvedTheme(),
        locale: localeRef.current,
      };
      void emitTo("widget", WIDGET_EVENT_STATE, payload).catch((err) => {
        runtimeLog.debug("pushStateToWidget failed", {
          error: formatLogError(err),
        });
      });
    };

    const initialPrefs = normalizeDesktopWidgetSettings(
      useStore.getState().db.settings.desktopWidget,
    );
    if (initialPrefs.enabled) {
      void api.openWidgetWindow(initialPrefs).catch((err) => {
        runtimeLog.debug("openWidgetWindow failed", {
          error: formatLogError(err),
        });
      });
    }

    const addListener = async (p: Promise<() => void>) => {
      const un = await p;
      if (!active) {
        un();
        return;
      }
      unlisteners.push(un);
    };

    const bind = async () => {
      try {
        await addListener(
          listen(WIDGET_EVENT_REQUEST_STATE, () => {
            if (active) pushStateToWidget();
          }),
        );
        if (!active) return;
        await addListener(
          listen<WidgetActionPayload>(WIDGET_EVENT_ACTION, (event) => {
            if (!active) return;
            const action = event.payload;
            const st = useStore.getState();
            switch (action.type) {
              case "toggleComplete":
                st.toggleComplete(action.id);
                break;
              case "toggleImportance":
                st.toggleImportance(action.id);
                break;
              case "setSort":
                st.setSort(action.viewKey, action.sort);
                break;
              case "addTask":
                st.addTask({
                  listId: action.listId,
                  title: action.title,
                  myDay: action.myDay,
                  importance:
                    action.important || (action.priority ?? 0) > 0
                      ? "high"
                      : "normal",
                  priority: action.priority,
                  dueDate: action.dueDate,
                  dueTime: action.dueTime,
                });
                break;
              case "updatePrefs": {
                const base = normalizeDesktopWidgetSettings(
                  st.db.settings.desktopWidget,
                );
                const patch: Partial<typeof base> = { ...action.patch };
                if (
                  patch.sizePreset &&
                  patch.sizePreset !== "custom" &&
                  patch.width === undefined &&
                  patch.height === undefined
                ) {
                  const size = DESKTOP_WIDGET_SIZE_PRESETS[patch.sizePreset];
                  patch.width = size.width;
                  patch.height = size.height;
                }
                if (patch.displayMode === "quickadd" && !patch.sizePreset) {
                  const size = DESKTOP_WIDGET_SIZE_PRESETS.compact;
                  patch.sizePreset = "compact";
                  patch.width = size.width;
                  patch.height = size.height;
                }
                const next = normalizeDesktopWidgetSettings({
                  ...base,
                  ...patch,
                });
                st.updateSettings({ desktopWidget: next });
                if (
                  patch.pinMode !== undefined ||
                  patch.locked !== undefined ||
                  patch.opacity !== undefined ||
                  patch.width !== undefined ||
                  patch.height !== undefined ||
                  patch.clickThrough !== undefined
                ) {
                  void api
                    .setWidgetWindowOptions({
                      pinMode: next.pinMode,
                      locked: next.locked,
                      opacity: next.opacity,
                      width: next.width,
                      height: next.height,
                      clickThrough: next.clickThrough,
                    })
                    .catch((err) => {
                      runtimeLog.debug("setWidgetWindowOptions failed", {
                        error: formatLogError(err),
                      });
                    });
                }
                break;
              }
              case "openMain":
                st.closeSettings();
                if (action.viewKey) {
                  st.setView(parseWidgetViewKey(action.viewKey));
                }
                if (action.taskId) {
                  st.selectTask(action.taskId);
                }
                break;
              case "closeWidget": {
                const cur = normalizeDesktopWidgetSettings(
                  st.db.settings.desktopWidget,
                );
                st.updateSettings({
                  desktopWidget: { ...cur, enabled: false },
                });
                void api.closeWidgetWindow().catch((err) => {
                  runtimeLog.debug("closeWidgetWindow failed", {
                    error: formatLogError(err),
                  });
                });
                break;
              }
            }
          }),
        );
        if (!active) return;
        await addListener(
          listen<WidgetBoundsPayload>(WIDGET_EVENT_BOUNDS, (event) => {
            if (!active) return;
            const { x, y, width, height } = event.payload;
            if (boundsTimer) clearTimeout(boundsTimer);
            boundsTimer = setTimeout(() => {
              const st = useStore.getState();
              const cur = normalizeDesktopWidgetSettings(
                st.db.settings.desktopWidget,
              );
              if (!cur.enabled) return;
              st.updateSettings({
                desktopWidget: normalizeDesktopWidgetSettings({
                  ...cur,
                  x,
                  y,
                  width,
                  height,
                  sizePreset: matchDesktopWidgetSizePreset(width, height),
                }),
              });
            }, 400);
          }),
        );
        if (!active) return;
        await addListener(
          listen(WIDGET_EVENT_CLOSED, () => {
            if (!active) return;
            const st = useStore.getState();
            const cur = normalizeDesktopWidgetSettings(
              st.db.settings.desktopWidget,
            );
            if (cur.enabled) {
              st.updateSettings({
                desktopWidget: { ...cur, enabled: false },
              });
            }
          }),
        );
        if (!active) return;
        await addListener(
          listen(TRAY_EVENT_TOGGLE_WIDGET, () => {
            if (!active) return;
            const st = useStore.getState();
            const cur = normalizeDesktopWidgetSettings(
              st.db.settings.desktopWidget,
            );
            const nextEnabled = !cur.enabled;
            const next = { ...cur, enabled: nextEnabled };
            st.updateSettings({ desktopWidget: next });
            if (nextEnabled) {
              void api.openWidgetWindow(next).catch((err) => {
                runtimeLog.debug("openWidgetWindow failed", {
                  error: formatLogError(err),
                });
              });
            } else {
              void api.closeWidgetWindow().catch((err) => {
                runtimeLog.debug("closeWidgetWindow failed", {
                  error: formatLogError(err),
                });
              });
            }
          }),
        );
        if (!active) return;
        await addListener(
          listen(TRAY_EVENT_TOGGLE_CLICKTHROUGH, () => {
            if (!active) return;
            const st = useStore.getState();
            const cur = normalizeDesktopWidgetSettings(
              st.db.settings.desktopWidget,
            );
            const next = { ...cur, clickThrough: !cur.clickThrough };
            st.updateSettings({ desktopWidget: next });
            void api
              .setWidgetWindowOptions({ clickThrough: next.clickThrough })
              .catch((err) => {
                runtimeLog.debug("setWidgetWindowOptions failed", {
                  error: formatLogError(err),
                });
              });
          }),
        );
      } catch (err) {
        runtimeLog.debug("widget listeners skipped", {
          error: formatLogError(err),
        });
      }
    };
    void bind();

    return () => {
      active = false;
      if (boundsTimer) clearTimeout(boundsTimer);
      for (const un of unlisteners) un();
    };
  }, [ready]);

  // 数据/主题/语言变化时实时推送给小组件（纯只读广播）
  useEffect(() => {
    if (!ready || !db.settings.desktopWidget?.enabled) return;
    const resolvedTheme =
      document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    const payload: WidgetStatePayload = { db, resolvedTheme, locale };
    void emitTo("widget", WIDGET_EVENT_STATE, payload).catch((err) => {
      runtimeLog.debug("broadcast state to widget failed", {
        error: formatLogError(err),
      });
    });
  }, [ready, db, locale, db.settings.theme]);

  // 仅在 macOS 上同步程序坞（Dock）应用角标计数
  useEffect(() => {
    if (!ready) return;
    const isMacOS =
      typeof navigator !== "undefined" &&
      /Mac/i.test(navigator.platform || navigator.userAgent);
    if (!isMacOS) return;
    const syncBadge = () => {
      const count = computeAppBadgeCount(useStore.getState().db);
      void api.setAppBadge(count).catch((err) => {
        runtimeLog.debug("setAppBadge failed", {
          error: formatLogError(err),
        });
      });
    };
    syncBadge();
    const midnightTimer = setInterval(syncBadge, 60 * 1000);
    return () => {
      clearInterval(midnightTimer);
    };
  }, [
    ready,
    db.tasks,
    db.settings.appBadgeMode,
    db.settings.showDueTodayInMyDay,
    db.settings.showOverdueInMyDay,
  ]);

  // 定时自动同步
  useEffect(() => {
    if (!ready) return;
    const interval = setInterval(() => {
      const st = useStore.getState();
      const s = st.db.settings;
      if (Date.now() - (s.lastSyncAt ?? 0) > 5 * 60 * 1000) void st.autoSync();
    }, 60 * 1000);
    const onBlur = () => void useStore.getState().flushSync();
    window.addEventListener("blur", onBlur);

    const initial = setTimeout(() => void useStore.getState().autoSync(), 6000);

    return () => {
      window.removeEventListener("blur", onBlur);
      clearInterval(interval);
      clearTimeout(initial);
    };
  }, [ready]);

  // 启动静默检查更新（遵循 24 小时节流与跳过版本设置，离线静默降级）
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const timer = setTimeout(() => {
      const st = useStore.getState();
      if (!shouldAutoCheckUpdate(st.db.settings)) return;
      void checkForDesktopUpdate(
        resolveUpdateMirrorUrl(st.db.settings.updateMirrorUrl),
      )
        .then((res) => {
          if (!alive) return;
          const latestState = useStore.getState();
          latestState.updateSettings({ lastUpdateCheckAt: Date.now() });
          if (
            res.hasUpdate &&
            !isVersionSkipped(latestState.db.settings, res.release.version)
          ) {
            setAvailableUpdate(res);
          }
        })
        .catch((err) => {
          updaterLog.warn("Silent startup update check failed", {
            error: formatLogError(err),
          });
        });
    }, 8000);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ready]);

  if (loadError) {
    const formatBackupDate = (name: string, modifiedAt?: number) => {
      const m = name.match(/(\d{4}-\d{2}-\d{2})/);
      if (m) return m[1];
      if (modifiedAt && Number.isFinite(modifiedAt)) {
        return new Date(modifiedAt).toLocaleString();
      }
      return name;
    };

    const handleRetryLoad = async () => {
      setRecoveryBusy(true);
      setRecoveryErr(null);
      setPendingRecoveryBackup(null);
      try {
        await retryInit();
      } finally {
        setRecoveryBusy(false);
      }
    };

    const executeBackupRestore = async (parsed: ReturnType<typeof validateDB>) => {
      setRecoveryBusy(true);
      setRecoveryErr(null);
      try {
        // 覆盖前先另存原始 todo-data.json，另存失败则中止恢复以保护原文件
        try {
          await api.backupRawDbFile();
        } catch (backupErr) {
          setRecoveryErr(
            t("storage.backupOriginalFailed", { err: formatLogError(backupErr) }),
          );
          return;
        }
        await recoverFromBackup(parsed);
        setPendingRecoveryBackup(null);
      } catch (err) {
        setRecoveryErr(
          t("storage.restoreFailed", { err: formatLogError(err) }),
        );
      } finally {
        setRecoveryBusy(false);
      }
    };

    const handleRestoreLatestBackup = async () => {
      setRecoveryBusy(true);
      setRecoveryErr(null);
      try {
        const list = await api.listBackups();
        for (const item of list) {
          try {
            const raw = await api.readBackup(item.name);
            const parsed = validateDB(JSON.parse(raw));
            if (loadError.kind === "read_error") {
              setPendingRecoveryBackup({
                name: item.name,
                date: formatBackupDate(item.name, item.modifiedAt),
                parsed,
              });
              return;
            }
            await executeBackupRestore(parsed);
            return;
          } catch {
            // 跳过损坏、不兼容或不可读的备份，继续尝试更早的一份
          }
        }
        setRecoveryErr(t("storage.noValidBackup"));
      } catch (err) {
        setRecoveryErr(
          t("storage.restoreFailed", { err: formatLogError(err) }),
        );
      } finally {
        setRecoveryBusy(false);
      }
    };

    return (
      <div className="app-frame">
        <TitleBar />
        <div
          className="overlay"
          style={{
            position: "fixed",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <div className="modal" style={{ maxWidth: 480, width: "100%" }}>
            <div className="modal-head">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <WarningIcon />
                <h3>{t("storage.loadErrorTitle")}</h3>
              </div>
            </div>
            <div className="modal-body" style={{ display: "grid", gap: 12 }}>
              <p style={{ margin: 0, lineHeight: 1.6 }}>
                {loadError.kind === "unsupported_schema"
                  ? t("storage.unsupportedSchemaDesc")
                  : loadError.kind === "corrupt"
                    ? t("storage.corruptDesc", { err: loadError.message })
                    : t("storage.readErrorDesc", { err: loadError.message })}
              </p>
              {loadError.corruptPath ? (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-secondary)",
                    wordBreak: "break-all",
                  }}
                >
                  {loadError.corruptPath}
                </div>
              ) : null}
              {pendingRecoveryBackup ? (
                <div className="status-line warn" style={{ fontSize: 13, lineHeight: 1.5 }}>
                  {t("storage.restoreConfirmReadError", {
                    name: pendingRecoveryBackup.name,
                    date: pendingRecoveryBackup.date,
                  })}
                </div>
              ) : null}
              {recoveryErr ? (
                <div className="status-line err" style={{ fontSize: 12 }}>
                  {recoveryErr}
                </div>
              ) : null}
            </div>
            <div
              className="modal-foot"
              style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "flex-end" }}
            >
              {pendingRecoveryBackup ? (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={recoveryBusy}
                    onClick={() => setPendingRecoveryBackup(null)}
                  >
                    {t("common.cancel")}
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={recoveryBusy}
                    onClick={() => void executeBackupRestore(pendingRecoveryBackup.parsed)}
                  >
                    {t("storage.confirmRestoreBtn")}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={recoveryBusy}
                    onClick={() => {
                      void api.openDataDir().catch((err) => {
                        setRecoveryErr(formatLogError(err));
                      });
                    }}
                  >
                    {t("storage.openDataDir")}
                  </button>
                  {loadError.kind !== "unsupported_schema" ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={recoveryBusy}
                      onClick={() => void handleRestoreLatestBackup()}
                    >
                      {t("storage.restoreLatestBackup")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn primary"
                    disabled={recoveryBusy}
                    onClick={() => void handleRetryLoad()}
                  >
                    {t("storage.retryLoad")}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div
        style={{
          height: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          color: "var(--text-secondary)",
        }}
      >
        <div className="brand-logo">
          <img src={assetUrl("logo.png")} alt="" />
        </div>
        {t("common.loading")}
      </div>
    );
  }

  return (
    <div className="app-frame">
      <TitleBar />
      <div
        className={`app-shell ${sidebarOpen ? "sidebar-open" : ""} ${
          sidebarCollapsed ? "sidebar-collapsed" : ""
        } ${sidebarResizing ? "sidebar-resizing" : ""}`}
        style={
          {
            "--sidebar-w": `${sidebarCollapsed ? SIDEBAR_RAIL_WIDTH : sidebarWidth}px`,
          } as CSSProperties
        }
      >
        <Sidebar
          collapsed={sidebarCollapsed}
          onExpand={() => updateSettings({ sidebarCollapsed: false })}
        />
        {narrow && sidebarOpen ? (
          <div
            className="sidebar-scrim"
            aria-hidden
            onClick={() => setSidebarOpen(false)}
          />
        ) : null}
        {sidebarCollapsed ? null : (
          <div
            className="sidebar-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-valuemin={200}
            aria-valuemax={420}
            aria-valuenow={Math.round(sidebarWidth)}
            title={t("desktop.sidebarResizeTitle")}
            onPointerDown={startSidebarResize}
            onDoubleClick={resetSidebarWidth}
          />
        )}
        <MainPane
          onOpenSidebar={() => setSidebarOpen(true)}
          narrow={narrow}
        />
        {selectedTaskId ? <TaskDetail /> : null}

      {settingsOpen ? (
        <div
          className="settings-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={t("settings.title")}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeSettings();
          }}
        >
          <SettingsPage />
        </div>
      ) : null}

      {dialog === "sync" ? <SyncDialog /> : null}
      {dialog === "agent" ? <AgentBridgeDialog /> : null}
      {dialog === "migration" ? <MigrationWizard /> : null}
      {updateDialogOpen && availableUpdate ? (
        <UpdateDialog
          info={availableUpdate}
          onClose={() => setUpdateDialogOpen(false)}
        />
      ) : null}
      <ConfirmDialog />
      <UndoToast />

      {availableUpdate && !updateBannerDismissed && !updateDialogOpen ? (
        <div className="update-toast-banner">
          <DownloadIcon size={15} />
          <span className="update-toast-text">
            {t("updater.bannerText", {
              version: availableUpdate.release.version,
            })}
          </span>
          <button
            type="button"
            className="btn small primary"
            onClick={() => {
              setUpdateDialogOpen(true);
              setUpdateBannerDismissed(true);
            }}
          >
            {t("updater.viewUpdate")}
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => setUpdateBannerDismissed(true)}
            aria-label={t("settings.closeNotice")}
          >
            <CloseSmallIcon size={14} />
          </button>
        </div>
      ) : null}

      {loadWarning && !warningDismissed ? (
        <div
          className="status-line warn"
          style={{
            position: "fixed",
            left: "50%",
            bottom: 20,
            transform: "translateX(-50%)",
            maxWidth: 640,
            boxShadow: "var(--shadow)",
            background: "var(--bg-main)",
            zIndex: 80,
          }}
        >
          <WarningIcon />
          <span style={{ flex: 1 }}>{loadWarning}</span>
          <button
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => setWarningDismissed(true)}
            aria-label={t("settings.closeNotice")}
          >
            <CloseSmallIcon />
          </button>
        </div>
      ) : null}
      </div>
    </div>
  );
}
