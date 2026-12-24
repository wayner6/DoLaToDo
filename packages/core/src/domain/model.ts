import { t, type LanguageSetting, type Locale, type MessageKey } from "../i18n";
import { todayISO } from "./dates";

export type ID = string;

/** 列表排序方式：我的顺序 / 重要 / 截止日期 / 已添加 / 字母顺序 */
export type SortKey = "manual" | "importance" | "due" | "added" | "alpha";

export const SMART_VIEWS = [
  "myday",
  "tomorrow",
  "important",
  "planned",
  "calendar",
  "tags",
  "all",
  "completed",
  "trash",
] as const;
export type SmartViewId = (typeof SMART_VIEWS)[number];
export type TaskPriority = 0 | 1 | 2 | 3 | 4 | 5;
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export type ToggleableSmartViewId =
  | "tomorrow"
  | "important"
  | "planned"
  | "calendar"
  | "all"
  | "completed";

/** 固定默认清单：不属于任何清单的新任务都进入这里 */
export const DEFAULT_LIST_ID = "list_default";

export interface Attachment {
  id: string;
  name: string;
  size: number;
  mime: string;
  relPath: string;
  updatedAt: number;
  updatedBy?: string;
  deletedAt?: number;
  /** 从回收站彻底清除的标记（保留 deletedAt 墓碑以防多端同步复活） */
  purged?: boolean;
}

export interface Step {
  id: string;
  title: string;
  completed: boolean;
  order: number;
  updatedAt: number;
  updatedBy?: string;
  deletedAt?: number;
  /** 从回收站彻底清除的标记（保留 deletedAt 墓碑以防多端同步复活） */
  purged?: boolean;
}

export type TaskReminder =
  | { kind: "offset"; minutes: number }
  | { kind: "dayOffset"; days: number; time: string }
  | { kind: "absolute"; at: number };

export type RecurrenceBasis = "schedule" | "completion";

export type RecurrenceFreq =
  | "daily"
  | "weekly"
  | "monthly"
  | "yearly"
  | "cn_workday";

export interface RecurrenceRule {
  freq: RecurrenceFreq;
  interval: number;
  /** 0 = 周日 … 6 = 周六 */
  byWeekday?: number[];
  /** 每月/每年保留的原始日号（1-31）；未设置时沿用当前实例的日 */
  anchorDay?: number;
  /** 每年保留的原始月份（0-11） */
  anchorMonth?: number;
  /** YYYY-MM-DD，最后一天 */
  endDate?: string;
  /** 总发生次数（含首次） */
  totalOccurrences?: number;
  /** 当前实例序号，从 1 开始 */
  occurrenceIndex?: number;
  /** 重复基准：schedule（按原计划日期，默认）/ completion（按实际完成日期） */
  basis?: RecurrenceBasis;
}

export type TaskKind = "todo" | "event";

/** 待办在日历时间轴上的计划专注时段（Timeblock），与截止日期 dueDate 互相独立 */
export interface TaskTimeblock {
  /** 计划执行日期 YYYY-MM-DD */
  date: string;
  /** 开始时间 HH:mm */
  startTime: string;
  /** 结束时间 HH:mm（严格晚于 startTime） */
  endTime: string;
}

export interface Task {
  id: string;
  listId: string;
  title: string;
  /** 条目类型：待办（可完成/逾期）或日程（时间驱动，不参与完成/逾期） */
  kind?: TaskKind;
  notes?: string;
  completed: boolean;
  completedAt?: number;
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
  deletedAt?: number;
  /** 从回收站彻底清除的标记（保留 deletedAt 墓碑以防多端同步复活） */
  purged?: boolean;
  /** 开始日期 YYYY-MM-DD；为空表示日期（点状）模式，非空表示时间段（段状）模式 */
  startDate?: string;
  /** 开始时间 HH:mm；仅段状且非全天模式生效 */
  startTime?: string;
  /** 截止/结束日期 YYYY-MM-DD */
  dueDate?: string;
  /** 截止/结束时间 HH:mm；仅非全天模式生效 */
  dueTime?: string;
  /** 是否全天；缺省时按 !startTime && !dueTime 推导 */
  isAllDay?: boolean;
  /** 待办的计划执行时段（仅 kind="todo" 生效，不改变截止日期 dueDate） */
  timeblock?: TaskTimeblock;
  /** 多提醒规则；同步维护最早触发时间戳到 reminderAt 保证旧客户端兼容 */
  reminders?: TaskReminder[];
  reminderAt?: number;
  importance: "normal" | "high";
  /** 0~5 颗星优先级（0 为无星，1~5 颗星自动同步 importance="high"） */
  priority?: TaskPriority;
  myDay?: string | null;
  steps: Step[];
  recurrence?: RecurrenceRule;
  tags?: string[];
  /** 单条待办自定义标识色（优先于所属列表的清单标识色） */
  accentColor?: string;
  attachments?: Attachment[];
  seriesId?: string;
  occurrenceKey?: string;
  order: number;
  /** 独立排序时间戳（拖拽排序仅刷新此字段，不覆盖任务内容 updatedAt） */
  orderUpdatedAt?: number;
  orderUpdatedBy?: string;
  sourceId?: string;
}

export interface ThemeImage {
  relPath: string;
  mime: string;
  name: string;
  size: number;
}

/** 列表 / 我的一天的主题：预设背景、自定义图片、emoji、独立标识色 */
export interface ListTheme {
  preset?: string;
  image?: ThemeImage;
  emoji?: string;
  /** 渐变主题背景（CSS background 值） */
  color?: string;
  /** 独立的清单标识色（hex，如 #c2396a），与背景主题解耦，用于日历色条与侧栏标识 */
  accent?: string;
}

export interface TaskList {
  id: string;
  name: string;
  theme?: ListTheme;
  order: number;
  /** 独立排序时间戳（拖拽排序仅刷新此字段，不覆盖列表内容 updatedAt） */
  orderUpdatedAt?: number;
  orderUpdatedBy?: string;
  /** 所属分组；undefined 表示未分组 */
  groupId?: string;
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
  deletedAt?: number;
  /** 从回收站彻底清除的标记（保留 deletedAt 墓碑以防多端同步复活） */
  purged?: boolean;
  sourceId?: string;
}

/** 侧栏列表分组：只负责组织列表，删除分组不影响其列表和任务 */
export interface TaskGroup {
  id: string;
  name: string;
  order: number;
  /** 独立排序时间戳（拖拽排序仅刷新此字段，不覆盖分组名称 updatedAt） */
  orderUpdatedAt?: number;
  orderUpdatedBy?: string;
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
  deletedAt?: number;
  /** 从回收站彻底清除的标记（保留 deletedAt 墓碑以防多端同步复活） */
  purged?: boolean;
  sourceId?: string;
}

export interface SharedValue {
  value: unknown;
  updatedAt: number;
  updatedBy: string;
}

export const SHARED_PROFILE_KEY = "profile";

/** 跨设备同步的个人资料（通过 db.shared["profile"] LWW 合并） */
export interface SharedProfile {
  name?: string;
  subtitle?: string;
  avatar?: ThemeImage;
}

/** 0 = 周日 … 6 = 周六 */
export type WeekStartDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type WeekStartsOnSetting = "system" | WeekStartDay;

export const WEEK_START_OPTIONS: {
  value: WeekStartsOnSetting;
  label: string;
}[] = [
  { value: "system", label: "系统默认" },
  { value: 0, label: "周日" },
  { value: 1, label: "周一" },
  { value: 2, label: "周二" },
  { value: 3, label: "周三" },
  { value: 4, label: "周四" },
  { value: 5, label: "周五" },
  { value: 6, label: "周六" },
];

export function isValidWeekStartsOn(value: unknown): value is WeekStartsOnSetting {
  return (
    value === "system" ||
    (typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 6)
  );
}

/** 将「一周的开始」偏好解析为日历首列星期（0 = 周日 … 6 = 周六） */
export function resolveWeekStartsOn(
  pref: WeekStartsOnSetting | undefined,
): WeekStartDay {
  if (typeof pref === "number" && pref >= 0 && pref <= 6) {
    return pref;
  }
  try {
    const localeName = Intl.DateTimeFormat().resolvedOptions().locale;
    const loc = new Intl.Locale(localeName) as Intl.Locale & {
      getWeekInfo?: () => { firstDay?: number };
      weekInfo?: { firstDay?: number };
    };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info && typeof info.firstDay === "number") {
      // Intl weekInfo: 1 = 周一 … 6 = 周六, 7 = 周日
      return (info.firstDay % 7) as WeekStartDay;
    }
    if (/-(US|CA|JP|TW|IL)\b/i.test(localeName)) return 0;
  } catch {
    /* ignore */
  }
  return 1;
}

export function getWeekStartOptions(
  locale?: Locale,
): { value: WeekStartsOnSetting; label: string }[] {
  return [
    { value: "system", label: t("weekStart.system", undefined, locale) },
    { value: 0, label: t("weekday.full.0", undefined, locale) },
    { value: 1, label: t("weekday.full.1", undefined, locale) },
    { value: 2, label: t("weekday.full.2", undefined, locale) },
    { value: 3, label: t("weekday.full.3", undefined, locale) },
    { value: 4, label: t("weekday.full.4", undefined, locale) },
    { value: 5, label: t("weekday.full.5", undefined, locale) },
    { value: 6, label: t("weekday.full.6", undefined, locale) },
  ];
}

export function weekStartsOnLabel(
  pref: WeekStartsOnSetting | undefined,
  locale?: Locale,
): string {
  const options = getWeekStartOptions(locale);
  const hit = options.find((opt) => opt.value === pref);
  return hit ? hit.label : t("weekday.full.1", undefined, locale);
}

/** Built-in default list ("list_default") displays localized "Tasks" / "任务" unless user renamed it */
export function displayListName(
  list: Pick<TaskList, "id" | "name"> | undefined,
  locale?: Locale,
): string {
  if (!list) return t("list.fallback", undefined, locale);
  if (
    list.id === DEFAULT_LIST_ID &&
    (list.name === "任务" || list.name === "Tasks" || !list.name.trim())
  ) {
    return t("list.defaultName", undefined, locale);
  }
  return list.name;
}

/** 移动端应用图标角标计数模式（仅本地保存） */
export type AppBadgeMode = "off" | "myday" | "overdue_and_today";

export function isValidAppBadgeMode(value: unknown): value is AppBadgeMode {
  return value === "off" || value === "myday" || value === "overdue_and_today";
}

/** 「我的一天」未完成任务次日顺延策略（仅本地保存） */
export type MyDayRolloverMode = "off" | "prompt" | "auto";

export function isValidMyDayRolloverMode(value: unknown): value is MyDayRolloverMode {
  return value === "off" || value === "prompt" || value === "auto";
}

/** PC 桌面小组件窗口层级：普通 / 置顶 / 贴靠桌面 */
export type DesktopWidgetPinMode = "normal" | "top" | "bottom";

export function isValidDesktopWidgetPinMode(
  value: unknown,
): value is DesktopWidgetPinMode {
  return value === "normal" || value === "top" || value === "bottom";
}

/** PC 桌面小组件显示模式：列表 / 迷你月历 / 今日时间轴 / 完成统计 / 快速添加 */
export type DesktopWidgetDisplayMode =
  | "list"
  | "calendar"
  | "timeline"
  | "stats"
  | "quickadd";

export function isValidDesktopWidgetDisplayMode(
  value: unknown,
): value is DesktopWidgetDisplayMode {
  return (
    value === "list" ||
    value === "calendar" ||
    value === "timeline" ||
    value === "stats" ||
    value === "quickadd"
  );
}

/** PC 桌面小组件尺寸档位 */
export type DesktopWidgetSizePreset = "compact" | "standard" | "large" | "custom";

export const DESKTOP_WIDGET_SIZE_PRESETS: Record<
  Exclude<DesktopWidgetSizePreset, "custom">,
  { width: number; height: number }
> = {
  compact: { width: 280, height: 260 },
  standard: { width: 320, height: 440 },
  large: { width: 400, height: 620 },
};

export function isValidDesktopWidgetSizePreset(
  value: unknown,
): value is DesktopWidgetSizePreset {
  return (
    value === "compact" ||
    value === "standard" ||
    value === "large" ||
    value === "custom"
  );
}

/** 根据窗口尺寸反推尺寸档位；与任一档位误差 ≤ 2px 视为该档位，否则自定义 */
export function matchDesktopWidgetSizePreset(
  width: number | undefined,
  height: number | undefined,
): DesktopWidgetSizePreset {
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return "custom";
  }
  for (const [preset, size] of Object.entries(DESKTOP_WIDGET_SIZE_PRESETS) as [
    Exclude<DesktopWidgetSizePreset, "custom">,
    { width: number; height: number },
  ][]) {
    if (
      Math.abs(size.width - width) <= 2 &&
      Math.abs(size.height - height) <= 2
    ) {
      return preset;
    }
  }
  return "custom";
}

/** PC 桌面小组件主题模式：跟随应用 / 浅色 / 深色 */
export type DesktopWidgetThemeMode = "follow" | "light" | "dark";

export function isValidDesktopWidgetThemeMode(
  value: unknown,
): value is DesktopWidgetThemeMode {
  return value === "follow" || value === "light" || value === "dark";
}

export type ResolvedTheme = "light" | "dark";

/** 解析小组件最终主题 */
export function resolveDesktopWidgetTheme(
  themeMode: DesktopWidgetThemeMode,
  appTheme: ResolvedTheme,
  _now: Date = new Date(),
): ResolvedTheme {
  if (themeMode === "light" || themeMode === "dark") return themeMode;
  return appTheme;
}

/** PC 桌面小组件本地配置（仅本地保存，不跨设备同步） */
export interface DesktopWidgetSettings {
  enabled: boolean;
  /** `smart:myday` | `smart:tomorrow` | `smart:important` | `smart:planned` | `list:<id>` */
  viewKey: string;
  /** 显示模式：list / calendar / timeline / stats / quickadd */
  displayMode: DesktopWidgetDisplayMode;
  pinMode: DesktopWidgetPinMode;
  /** 尺寸档位；手动缩放后为 custom */
  sizePreset: DesktopWidgetSizePreset;
  /** 组件独立主题 */
  themeMode: DesktopWidgetThemeMode;
  /** 是否显示底部「已完成」折叠区 */
  showCompleted: boolean;
  /** 鼠标穿透（壁纸模式），需从托盘菜单关闭 */
  clickThrough: boolean;
  locked: boolean;
  /** 窗口背景不透明度：0.0（全透明融壁纸） - 1.0 */
  opacity: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export const DEFAULT_DESKTOP_WIDGET_SETTINGS: DesktopWidgetSettings = {
  enabled: false,
  viewKey: "smart:all",
  displayMode: "list",
  pinMode: "normal",
  sizePreset: "standard",
  themeMode: "follow",
  showCompleted: true,
  clickThrough: false,
  locked: false,
  opacity: 0.85,
  width: 320,
  height: 440,
};

function clampFinite(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function normalizeDesktopWidgetSettings(
  raw: Partial<DesktopWidgetSettings> | undefined,
): DesktopWidgetSettings {
  const x =
    typeof raw?.x === "number" && Number.isFinite(raw.x)
      ? Math.round(raw.x)
      : undefined;
  const y =
    typeof raw?.y === "number" && Number.isFinite(raw.y)
      ? Math.round(raw.y)
      : undefined;
  const width = Math.round(
    clampFinite(
      raw?.width,
      240,
      800,
      DEFAULT_DESKTOP_WIDGET_SETTINGS.width ?? 320,
    ),
  );
  const height = Math.round(
    clampFinite(
      raw?.height,
      120,
      1000,
      DEFAULT_DESKTOP_WIDGET_SETTINGS.height ?? 440,
    ),
  );
  return {
    enabled:
      typeof raw?.enabled === "boolean"
        ? raw.enabled
        : DEFAULT_DESKTOP_WIDGET_SETTINGS.enabled,
    viewKey:
      typeof raw?.viewKey === "string" &&
      (raw.viewKey.startsWith("smart:") || raw.viewKey.startsWith("list:"))
        ? raw.viewKey === "smart:myday" ||
          raw.viewKey === "smart:tomorrow" ||
          raw.viewKey === "smart:planned"
          ? "smart:all"
          : raw.viewKey
        : DEFAULT_DESKTOP_WIDGET_SETTINGS.viewKey,
    displayMode: isValidDesktopWidgetDisplayMode(raw?.displayMode)
      ? raw.displayMode
      : DEFAULT_DESKTOP_WIDGET_SETTINGS.displayMode,
    pinMode: isValidDesktopWidgetPinMode(raw?.pinMode)
      ? raw.pinMode
      : DEFAULT_DESKTOP_WIDGET_SETTINGS.pinMode,
    sizePreset: isValidDesktopWidgetSizePreset(raw?.sizePreset)
      ? raw.sizePreset
      : matchDesktopWidgetSizePreset(width, height),
    themeMode: isValidDesktopWidgetThemeMode(raw?.themeMode)
      ? raw.themeMode
      : DEFAULT_DESKTOP_WIDGET_SETTINGS.themeMode,
    showCompleted:
      typeof raw?.showCompleted === "boolean"
        ? raw.showCompleted
        : DEFAULT_DESKTOP_WIDGET_SETTINGS.showCompleted,
    clickThrough:
      typeof raw?.clickThrough === "boolean"
        ? raw.clickThrough
        : DEFAULT_DESKTOP_WIDGET_SETTINGS.clickThrough,
    locked:
      typeof raw?.locked === "boolean"
        ? raw.locked
        : DEFAULT_DESKTOP_WIDGET_SETTINGS.locked,
    opacity: Number(
      clampFinite(
        raw?.opacity,
        0.0,
        1.0,
        DEFAULT_DESKTOP_WIDGET_SETTINGS.opacity,
      ).toFixed(2),
    ),
    x,
    y,
    width,
    height,
  };
}

export type GlassBackdrop = "mist" | "aurora" | "warm" | "sage" | "minimal";
export type GlassIntensity = "subtle" | "balanced" | "vivid";
export type UiDensity = "compact" | "comfortable" | "spacious";
export type AccentColorPreset =
  | "sapphire"
  | "emerald"
  | "violet"
  | "amber"
  | "rose"
  | "teal";
export type FontSizePreset = "small" | "medium" | "large";
export type CloseBehavior = "tray" | "quit";
export type StartupViewMode =
  | "myday"
  | "planned"
  | "calendar"
  | "all"
  | "important"
  | "tags"
  | "last";

export interface Settings {
  theme: "light" | "dark" | "system";
  /** 界面语言：system（跟随系统，非中文默认英文）| en | zh-CN */
  language: LanguageSetting;
  autoPurgeCompletedDays: number;
  reminderEnabled: boolean;
  /** 移动端应用图标角标模式：off | myday | overdue_and_today */
  appBadgeMode: AppBadgeMode;
  startMinimized: boolean;
  globalShortcutEnabled: boolean;
  lastSyncAt?: number;
  webdavUrl?: string;
  webdavUser?: string;
  webdavEncrypt?: boolean;
  graphClientId?: string;
  /** 每个视图各自的排序选择，key 为 `list:<id>` 或 `smart:<id>`；仅本地保存 */
  sortBy?: Record<string, SortKey>;
  /** 已折叠的分组 id；仅本地保存 */
  collapsedGroups: string[];
  /** 各视图已折叠的任务分组 key（`viewKey` → section keys）；仅本地保存 */
  collapsedSections?: Record<string, string[]>;
  /** 侧栏宽度（px）；仅本地保存 */
  sidebarWidth?: number;
  /** 侧栏是否收起为图标栏；仅本地保存 */
  sidebarCollapsed?: boolean;
  /** 本地头像；仅本地保存 */
  avatar?: ThemeImage;
  /** 本地自定义显示名称；未填时回退为 MacroHard Todo */
  profileName?: string;
  /** 本地自定义副标题/签名；未填时回退为 WebDAV 用户名 */
  profileSubtitle?: string;
  /** 在列表顶部添加新任务 */
  addTasksOnTop: boolean;
  /** 将标星任务移至列表顶部 */
  moveStarredToTop: boolean;
  /** 完成任务时播放提示音 */
  playCompletionSound: boolean;
  /** 移动端交互分级触觉震动反馈（仅本地保存） */
  hapticsEnabled: boolean;
  /** 删除任务/列表/空分组前弹窗确认 */
  confirmBeforeDelete: boolean;
  /** 逾期的重复任务完成后只前进一次、逐次补做；默认直接跳到今天或之后 */
  recurrenceCatchUp?: boolean;
  /** 一周的开始：系统默认 或 0 = 周日 … 6 = 周六 */
  weekStartsOn: WeekStartsOnSetting;
  /** 侧栏智能列表显隐（我的一天固定显示） */
  smartListVisibility: Record<ToggleableSmartViewId, boolean>;
  /** 自动隐藏空的智能列表 */
  autoHideEmptySmartLists: boolean;
  /** 在「我的一天」中自动显示今天截止的任务 */
  showDueTodayInMyDay: boolean;
  /** 在「我的一天」中自动显示已逾期的未完成任务 */
  showOverdueInMyDay: boolean;
  /** 「我的一天」未完成任务顺延策略：off | prompt | auto */
  myDayRollover: MyDayRolloverMode;
  /** 顺延水位线（YYYY-MM-DD，仅本地保存）：用于跨周末/休假顺延并防止反复提示或拉出陈旧任务 */
  myDayRolloverWatermark?: string;
  /** PC 桌面悬浮小组件配置（仅本地保存） */
  desktopWidget?: DesktopWidgetSettings;
  /** 启动时自动检查应用更新（默认 true，每 24 小时最多一次，仅本地保存） */
  autoCheckUpdates: boolean;
  /** 上次检查更新的时间戳（epoch ms，仅本地保存） */
  lastUpdateCheckAt?: number;
  /** 用户选择跳过的版本号（如 `0.3.0`，仅本地保存） */
  skippedUpdateVersion?: string;
  /** GitHub 更新加速镜像前缀（如 `https://gh-proxy.com/`，空字符串为直连 GitHub，仅本地保存） */
  updateMirrorUrl?: string;
  /** 毛玻璃画布氛围色（仅本地保存） */
  glassBackdrop?: GlassBackdrop;
  /** 毛玻璃磨砂通透度（仅本地保存） */
  glassIntensity?: GlassIntensity;
  /** 列表与卡片排布密度（仅本地保存） */
  uiDensity?: UiDensity;
  /** 全局强调色（仅本地保存） */
  accentColor?: AccentColorPreset;
  /** 界面字号（仅本地保存） */
  fontSize?: FontSizePreset;
  /** 点击窗口关闭按钮时的行为：缩小到托盘 | 直接退出（仅本地保存） */
  closeBehavior?: CloseBehavior;
  /** 启动时默认打开的视图（仅本地保存） */
  startupView?: StartupViewMode;
  /** 上次访问的视图 key（用于 startupView === "last"，仅本地保存） */
  lastViewKey?: string;
}

export interface DB {
  schemaVersion: 1;
  deviceId: string;
  lists: TaskList[];
  groups: TaskGroup[];
  tasks: Task[];
  shared: Record<string, SharedValue>;
  settings: Settings;
}

export interface ThemeColor {
  name: string;
  labelKey: MessageKey;
  value: string;
  /** 浅色背景：标题和操作区使用深色文字 */
  light?: boolean;
}

export const THEME_COLORS: ThemeColor[] = [
  {
    name: "蓝",
    labelKey: "theme.color.blue",
    value: "linear-gradient(135deg, #7d97dd 0%, #6c8cd5 50%, #5f7dc6 100%)",
  },
  {
    name: "紫",
    labelKey: "theme.color.purple",
    value: "linear-gradient(135deg, #b47fc2 0%, #a66bb5 50%, #965ca5 100%)",
  },
  {
    name: "玫红",
    labelKey: "theme.color.rose",
    value: "linear-gradient(135deg, #dc7f9b 0%, #d16a8a 50%, #c05677 100%)",
  },
  {
    name: "红",
    labelKey: "theme.color.red",
    value: "linear-gradient(135deg, #d46d6d 0%, #c85a5a 50%, #b84a4a 100%)",
  },
  {
    name: "绿",
    labelKey: "theme.color.green",
    value: "linear-gradient(135deg, #589a73 0%, #4a8a64 50%, #3e7a57 100%)",
  },
  {
    name: "青",
    labelKey: "theme.color.teal",
    value: "linear-gradient(135deg, #479995 0%, #3a8a86 50%, #317774 100%)",
  },
  {
    name: "灰",
    labelKey: "theme.color.gray",
    value: "linear-gradient(135deg, #8797a5 0%, #7a8a99 50%, #6c7c8a 100%)",
  },
  {
    name: "浅蓝",
    labelKey: "theme.color.lightBlue",
    light: true,
    value: "linear-gradient(135deg, #d3e0f5 0%, #c8d8f0 50%, #b9cde8 100%)",
  },
  {
    name: "淡紫",
    labelKey: "theme.color.lavender",
    light: true,
    value: "linear-gradient(135deg, #e8e0f5 0%, #e0d6f0 50%, #d4c8e8 100%)",
  },
  {
    name: "浅粉",
    labelKey: "theme.color.pink",
    light: true,
    value: "linear-gradient(135deg, #f5e2e9 0%, #f0d6e0 50%, #e6c8d4 100%)",
  },
  {
    name: "杏",
    labelKey: "theme.color.apricot",
    light: true,
    value: "linear-gradient(135deg, #f5e2d7 0%, #f0d6c8 50%, #e6c8b8 100%)",
  },
  {
    name: "薄荷",
    labelKey: "theme.color.mint",
    light: true,
    value: "linear-gradient(135deg, #e0f5ee 0%, #d6f0e6 50%, #c8e6da 100%)",
  },
  {
    name: "浅青",
    labelKey: "theme.color.lightTeal",
    light: true,
    value: "linear-gradient(135deg, #dcefef 0%, #d0e8e8 50%, #c0dede 100%)",
  },
  {
    name: "浅灰",
    labelKey: "theme.color.lightGray",
    light: true,
    value: "linear-gradient(135deg, #f0f0f0 0%, #e8e8e8 50%, #dcdcdc 100%)",
  },
];

export function themeColorName(color: ThemeColor, locale?: Locale): string {
  return t(color.labelKey, undefined, locale);
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "system",
  language: "system",
  autoPurgeCompletedDays: 0,
  reminderEnabled: true,
  appBadgeMode: "myday",
  startMinimized: false,
  globalShortcutEnabled: true,
  webdavEncrypt: false,
  sortBy: {},
  collapsedGroups: [],
  sidebarWidth: 240,
  sidebarCollapsed: false,
  addTasksOnTop: true,
  moveStarredToTop: true,
  playCompletionSound: true,
  hapticsEnabled: true,
  confirmBeforeDelete: true,
  weekStartsOn: 1,
  smartListVisibility: {
    tomorrow: false,
    important: true,
    planned: true,
    calendar: true,
    all: true,
    completed: true,
  },
  autoHideEmptySmartLists: false,
  showDueTodayInMyDay: true,
  showOverdueInMyDay: false,
  myDayRollover: "off",
  autoCheckUpdates: true,
};

export function nowMs(): number {
  return Date.now();
}

/** 确保固定的「任务」默认清单存在；被误删时恢复 */
export function ensureDefaultList(db: DB): DB {
  const deviceId = db.deviceId;
  const now = nowMs();
  const existing = db.lists.find((l) => l.id === DEFAULT_LIST_ID);
  if (!existing) {
    return {
      ...db,
      lists: [
        ...db.lists,
        {
          id: DEFAULT_LIST_ID,
          name: "任务",
          order: 0,
          createdAt: now,
          updatedAt: now,
          updatedBy: deviceId,
        },
      ],
    };
  }
  if (existing.deletedAt) {
    return {
      ...db,
      lists: db.lists.map((l) =>
        l.id === DEFAULT_LIST_ID
          ? {
              ...l,
              name: l.name || "任务",
              deletedAt: undefined,
              updatedAt: now,
              updatedBy: deviceId,
            }
          : l,
      ),
    };
  }
  return db;
}

export function uid(prefix = ""): string {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${id}` : id;
}

export function newDeviceId(): string {
  return uid("dev");
}

export function createDB(deviceId: string): DB {
  const now = nowMs();
  const tasksList: TaskList = {
    id: DEFAULT_LIST_ID,
    name: "任务",
    order: 0,
    createdAt: now,
    updatedAt: now,
    updatedBy: deviceId,
  };
  return {
    schemaVersion: 1,
    deviceId,
    lists: [tasksList],
    groups: [],
    tasks: [],
    shared: {},
    settings: {
      ...DEFAULT_SETTINGS,
      smartListVisibility: { ...DEFAULT_SETTINGS.smartListVisibility },
    },
  };
}

export function createTask(
  deviceId: string,
  input: Partial<Task> & { listId: string; title: string },
): Task {
  const now = nowMs();
  const kind: TaskKind =
    input.kind === "todo"
      ? "todo"
      : input.kind === "event"
        ? "event"
        : input.startDate
          ? "event"
          : "todo";
  const isEvent = kind === "event";
  return {
    id: uid("task"),
    listId: input.listId,
    title: input.title,
    kind,
    notes: input.notes,
    completed: input.completed ?? false,
    completedAt: input.completedAt,
    createdAt: now,
    updatedAt: now,
    updatedBy: deviceId,
    // 日程必须占用时间：缺失日期时按截止日期或今天兜底，保持 todo ⇔ 无 startDate 的不变量
    startDate: isEvent ? (input.startDate ?? input.dueDate ?? todayISO()) : undefined,
    startTime: isEvent ? input.startTime : undefined,
    dueDate: input.dueDate,
    dueTime: input.dueTime,
    isAllDay: input.isAllDay,
    timeblock: isEvent ? undefined : input.timeblock,
    reminders: input.reminders,
    reminderAt: input.reminderAt,
    importance:
      (input.priority ?? (input.importance === "high" ? 3 : 0)) > 0
        ? "high"
        : "normal",
    priority:
      input.priority !== undefined
        ? input.priority
        : input.importance === "high"
          ? 3
          : 0,
    myDay: input.myDay ?? null,
    steps: input.steps ?? [],
    recurrence: isEvent ? undefined : input.recurrence,
    tags: input.tags,
    accentColor: input.accentColor,
    attachments: input.attachments,
    seriesId: input.seriesId,
    occurrenceKey: input.occurrenceKey,
    order: input.order ?? 0,
    sourceId: input.sourceId,
  };
}

export function createStep(deviceId: string, title: string, order: number): Step {
  return {
    id: uid("step"),
    title,
    completed: false,
    order,
    updatedAt: nowMs(),
    updatedBy: deviceId,
  };
}

export function createGroup(deviceId: string, name: string, order: number): TaskGroup {
  const now = nowMs();
  return {
    id: uid("group"),
    name,
    order,
    createdAt: now,
    updatedAt: now,
    updatedBy: deviceId,
  };
}

export const CURRENT_SCHEMA_VERSION = 1;

const KNOWN_DB_KEYS = new Set([
  "schemaVersion",
  "deviceId",
  "lists",
  "groups",
  "tasks",
  "shared",
  "settings",
]);

/** 保留旧客户端不认识的顶层扩展字段，防止合并或规范化时静默丢弃 */
export function preserveUnknownTopLevelFields(
  target: DB,
  ...sources: Array<Partial<DB> | Record<string, unknown> | null | undefined>
): DB {
  let extras: Record<string, unknown> | null = null;
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src)) {
      if (!KNOWN_DB_KEYS.has(k) && v !== undefined) {
        if (!extras) extras = {};
        extras[k] = v;
      }
    }
  }
  return extras ? ({ ...extras, ...target } as DB) : target;
}

/**
 * 确定性修复孤儿引用（不刷新 updatedAt，保证多端合并收敛且不震荡上传）：
 * - 未删除但所属列表不存在/已删除的任务 → 归入 DEFAULT_LIST_ID
 * - 未删除但所属分组不存在/已删除的列表 → 清空 groupId
 */
export function repairOrphans(db: DB): DB {
  const activeListIds = new Set(
    db.lists.filter((l) => !l.deletedAt).map((l) => l.id),
  );
  const activeGroupIds = new Set(
    (db.groups ?? []).filter((g) => !g.deletedAt).map((g) => g.id),
  );

  let listsChanged = false;
  const lists = db.lists.map((l) => {
    if (!l.deletedAt && l.groupId && !activeGroupIds.has(l.groupId)) {
      listsChanged = true;
      return { ...l, groupId: undefined };
    }
    return l;
  });

  let tasksChanged = false;
  const tasks = db.tasks.map((task) => {
    if (!task.deletedAt && !activeListIds.has(task.listId)) {
      tasksChanged = true;
      return { ...task, listId: DEFAULT_LIST_ID };
    }
    return task;
  });

  if (!listsChanged && !tasksChanged) return db;
  const nextDb: DB = { ...db, lists, tasks };
  return tasksChanged ? ensureDefaultList(nextDb) : nextDb;
}

export function activeLists(db: DB): TaskList[] {
  return db.lists.filter((l) => !l.deletedAt).sort((a, b) => a.order - b.order);
}

export function activeGroups(db: DB): TaskGroup[] {
  return (db.groups ?? [])
    .filter((g) => !g.deletedAt)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function activeTasks(db: DB): Task[] {
  return db.tasks.filter((t) => !t.deletedAt);
}

/** 归一化任务星级优先级（0~5 颗星）；兼容旧数据 importance="high" 默认映射为 3 颗星 */
export function taskPriority(
  task: Pick<Task, "priority" | "importance">,
): TaskPriority {
  if (typeof task.priority === "number" && Number.isFinite(task.priority)) {
    const clamped = Math.max(0, Math.min(5, Math.round(task.priority)));
    return clamped as TaskPriority;
  }
  return task.importance === "high" ? 3 : 0;
}

/**
 * 彻底删除：只留下防止多端复活所需的字段，清空标题、备注、步骤、附件等全部内容。
 * 不改 updatedAt；已清空的任务原样返回，避免同步时反复产生变化。
 */
export function scrubPurgedTask(task: Task): Task {
  const clean: Task = {
    id: task.id,
    listId: task.listId,
    title: "",
    kind: "todo",
    completed: false,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    updatedBy: task.updatedBy,
    deletedAt: task.deletedAt ?? task.updatedAt,
    purged: true,
    importance: "normal",
    steps: [],
    attachments: [],
    order: task.order,
    orderUpdatedAt: task.orderUpdatedAt,
    orderUpdatedBy: task.orderUpdatedBy,
    // 外部导入靠它去重，保留后再次导入不会把已删除的任务带回来
    sourceId: task.sourceId,
  };
  const isClean = Object.entries(task).every(
    ([key, value]) =>
      value === undefined ||
      JSON.stringify(value) === JSON.stringify(clean[key as keyof Task]),
  );
  return isClean ? task : clean;
}

/** 回收站里超过保留期的任务：列表里已经看不到，内容也应清空 */
export function isExpiredTrash(task: Task, now = Date.now()): boolean {
  return Boolean(task.deletedAt) && now - task.deletedAt! > TRASH_RETENTION_MS;
}

/** 回收站中的任务（软删除 30 天内且未被彻底清除，按删除时间倒序） */
export function trashedTasks(db: DB, now = Date.now()): Task[] {
  return db.tasks
    .filter(
      (t) =>
        Boolean(t.deletedAt) &&
        !t.purged &&
        now - (t.deletedAt ?? 0) <= TRASH_RETENTION_MS,
    )
    .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

export function tasksInList(db: DB, listId: string): Task[] {
  return activeTasks(db)
    .filter((t) => t.listId === listId)
    .sort((a, b) => a.order - b.order);
}

export function taskById(db: DB, id: string | null): Task | undefined {
  if (!id) return undefined;
  return db.tasks.find((t) => t.id === id);
}

export function listById(db: DB, id: string | null): TaskList | undefined {
  if (!id) return undefined;
  return db.lists.find((l) => l.id === id);
}

export function resolveProfile(
  db: Pick<DB, "shared" | "settings">,
): SharedProfile {
  const shared = db.shared?.[SHARED_PROFILE_KEY]?.value;
  if (shared && typeof shared === "object") {
    const raw = shared as SharedProfile;
    return {
      name: typeof raw.name === "string" ? raw.name : undefined,
      subtitle: typeof raw.subtitle === "string" ? raw.subtitle : undefined,
      avatar:
        raw.avatar && typeof raw.avatar === "object" && raw.avatar.relPath
          ? raw.avatar
          : undefined,
    };
  }
  return {
    name: db.settings.profileName,
    subtitle: db.settings.profileSubtitle,
    avatar: db.settings.avatar,
  };
}

export function profileDisplay(
  source:
    | Pick<DB, "shared" | "settings">
    | Pick<Settings, "profileName" | "profileSubtitle" | "webdavUser">,
): { name: string; subtitle?: string } {
  if ("settings" in source && "shared" in source) {
    const p = resolveProfile(source);
    return {
      name: p.name?.trim() || "DoLaToDo",
      subtitle:
        p.subtitle?.trim() || source.settings.webdavUser?.trim() || undefined,
    };
  }
  const name = source.profileName?.trim() || "DoLaToDo";
  const subtitle =
    source.profileSubtitle?.trim() ||
    source.webdavUser?.trim() ||
    undefined;
  return { name, subtitle };
}

export function completeRatio(task: Task): number {
  const active = task.steps.filter((s) => !s.deletedAt);
  if (active.length === 0) return task.completed ? 1 : 0;
  return active.filter((s) => s.completed).length / active.length;
}
