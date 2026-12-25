# Design: Issue #10 — Desktop Floating Widget Window

## 1. Single-Writer Cross-Window Architecture

```
┌───────────────────────────┐   Tauri Event: widget:state (DB + theme + locale)   ┌───────────────────────────┐
│   Main Window ("main")    │ ──────────────────────────────────────────────────► │  Widget Window ("widget") │
│  - Owns Zustand store     │                                                     │  - Read-only state mirror │
│  - Sole save_db writer    │ ◄────────────────────────────────────────────────── │  - Translucent sticky UI  │
│  - Runs WebDAV sync/badge │   Tauri Event: widget:action (toggle/add/prefs/open)│  - Emits actions to main  │
└───────────────────────────┘                                                     └───────────────────────────┘
```

- Why Single-Writer wins:
  - Eliminates race conditions on `todo-data.json` atomic writes & WebDAV sync.
  - Reuses 100% of `createTodoStore` logic (recurring next-task creation, `touch(deviceId)`, `addTasksOnTop`, `moveStarredToTop`, `playCompletionSound`, taskbar badge recount).
  - Main window stays alive in tray when hidden (`CloseRequested` hides `"main"`), so `"widget"` stays live even when `"main"` is closed to tray!

## 2. Data Model (`packages/core/src/domain/model.ts`)

```ts
export type DesktopWidgetPinMode = "normal" | "top" | "bottom";

export interface DesktopWidgetSettings {
  enabled: boolean;
  viewKey: string;
  pinMode: DesktopWidgetPinMode;
  locked: boolean;
  opacity: number; // 0.4 .. 1.0
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}
```
- Stored at `db.settings.desktopWidget` (local-only, untouched by `mergeDB`).
- `DEFAULT_DESKTOP_WIDGET_SETTINGS`: `{ enabled: false, viewKey: "smart:myday", pinMode: "normal", locked: false, opacity: 0.9, width: 320, height: 440 }`.
- `normalizeDesktopWidgetSettings(raw)` clamps `opacity` into `[0.4, 1.0]`, `width` into `[260, 800]`, `height` into `[260, 1000]`, validates `pinMode`, and ensures finite `x`/`y`.

## 3. Rust Multi-Window Implementation (`apps/desktop/src-tauri/src/lib.rs`)

- Struct `WidgetWindowOptions { x?: f64, y?: f64, width?: f64, height?: f64, pin_mode?: String, locked?: bool }`.
- Helper `sanitize_widget_size(w, h) -> (f64, f64)` (unit-tested in Rust!) clamping `(w, h)` to `[260.0..=800.0, 260.0..=1000.0]`.
- `open_widget_window(app, options)`:
  - If `"widget"` exists: apply options, `show()`, `unminimize()`, return `Ok(())`.
  - Otherwise build `WebviewWindowBuilder::new(&app, "widget", WebviewUrl::App("index.html?window=widget".into()))`:
    - `.title("DoLaToDo Widget")`
    - `.inner_size(w, h)` + optional `.position(x, y)`
    - `.min_inner_size(260.0, 260.0)`
    - `.decorations(false)`
    - `.transparent(true)` (on Windows/Linux; and on macOS with `"macOSPrivateApi": true` in `tauri.conf.json`)
    - `.skip_taskbar(true)`
    - `.resizable(!locked)`
    - `.always_on_top(pin == "top")`
    - `.always_on_bottom(pin == "bottom")`
    - `.shadow(true)`
- `on_window_event`:
  - `window.label() == "main"` → existing hide-to-tray on `CloseRequested` + DPI badge refresh on `ScaleFactorChanged`.
  - `window.label() == "widget"` →
    - `Moved(pos)` / `Resized(size)` → emit `"widget:bounds"` `{ x, y, width, height }` using logical coordinates (`pos.to_logical(scale)`, `size.to_logical(scale)`).
    - `Destroyed` → emit `"widget:closed"` so `main` updates `enabled: false` if closed externally.
- Tray menu: add `"widget"` item (`"桌面小组件"` / `"Desktop Widget"`) that emits `"toggle-desktop-widget"` to `"main"` (so `"main"` toggles `settings.desktopWidget.enabled` and opens/closes cleanly!).

## 4. Compatibility & Rollback

- `tauri.conf.json`: add `"macOSPrivateApi": true` under `"app"` (safe for direct DMG releases; enables transparent frameless widget on macOS too).
- `capabilities/default.json`: expand `"windows": ["main", "widget"]` and add `"core:window:allow-start-dragging"`.
- Zero changes to mobile or agent-bridge; old `todo-data.json` files normalize seamlessly with `desktopWidget.enabled = false`.

---

# 优化迭代 v2 设计

## 5. 设置模型扩展（`packages/core/src/domain/model.ts`）

```ts
export type DesktopWidgetSizePreset = "compact" | "standard" | "large" | "custom";
export type DesktopWidgetThemeMode = "follow" | "light" | "dark" | "night";
export type DesktopWidgetDisplayMode =
  | "list" | "calendar" | "timeline" | "stats" | "quickadd";

interface DesktopWidgetSettings {
  // v1 字段保持不变 …
  sizePreset: DesktopWidgetSizePreset;
  themeMode: DesktopWidgetThemeMode;
  showCompleted: boolean;
  clickThrough: boolean;
}
```

- 常量 `DESKTOP_WIDGET_SIZE_PRESETS: Record<"compact"|"standard"|"large", {width;height}>`。
- `normalizeDesktopWidgetSettings` 对新增字段做白名单校验并回填默认值，旧数据无缝升级。
- 纯函数 `matchDesktopWidgetSizePreset(width, height)`：与三档尺寸误差 ≤ 2px 时返回档位，否则 `custom`；供 `widget:bounds` 持久化时判定。
- 纯函数 `resolveDesktopWidgetTheme(themeMode, appTheme, now)`：`night` 时 19:00–07:00 返回 `dark`，其余 `light`/`follow` 直通。

## 6. 小组件 UI 结构（`apps/desktop/src/components/widget/DesktopWidget.tsx`）

```
widget-shell[data-widget-mode][data-widget-density]
├─ header: 标题/视图选择 + 模式图标 + 齿轮 + 打开主窗口 + 关闭
├─ settings-panel（齿轮/右键）：模式 / 尺寸 / 主题 / 透明度 / 层级 / 锁定 / 显示已完成 / 鼠标穿透
├─ body
│   ├─ list: sections(逾期/今天/明天/更晚/无日期 或 sectionsForView) + 已完成折叠区
│   ├─ calendar: 现有迷你月历 + 选中日任务
│   ├─ timeline: 今日任务按 dueTime 分组（时间标签 + 全天）
│   ├─ stats: 近 30 天柱状图 + 今日/总计/日均
│   └─ quickadd: 仅输入框
└─ add-bar（list/calendar/timeline 模式显示）
```

- 密度：`shell.offsetWidth < 300` → `compact` 密度，隐藏星标/日期徽标；`>= 360` → `roomy`。
- 主题：`resolveDesktopWidgetTheme(prefs.themeMode, payload.resolvedTheme)` 写入 `documentElement.dataset.theme`。
- 已完成折叠状态为组件本地 UI 状态（不落盘）。
- 数据全部来自 `payload.db`，动作仍通过 `widget:action` 交给主窗口执行（单写者不变）。

## 7. Rust 窗口能力扩展（`apps/desktop/src-tauri/src/lib.rs`）

- `WidgetWindowOptions` 增加 `click_through: Option<bool>`。
- `apply_widget_options`：
  - `width/height` 存在且与当前 inner_size 差异 > 1px 时 `set_size(LogicalSize)`；
  - `click_through` → `set_ignore_cursor_events(v)`（忽略失败）。
- 新增纯函数 `snap_to_work_area(pos, size, work_area, threshold) -> (f64, f64)`：四边 12px 内吸附，单测覆盖。
- 新增 `clamp_widget_position(pos, monitors) -> (f64, f64)`：保留完全落在某个显示器工作区内的位置；否则夹取到最近显示器工作区；无有效显示器时返回 `None` → 居中。
  - 通过 `app.available_monitors()` / `primary_monitor()` 获取工作区（monitor.position + monitor.size；工作区 API 不可用时退化为整屏）。
- `open_widget_window` 中先 clamp 位置再 `.position()`。
- `on_window_event` `Moved`：吸附后如位置变化，`set_position`；用 `AtomicBool` 防重入。
- 新增全局快捷键 `Ctrl+Alt+W` → `emit_to("main", "toggle-desktop-widget")`。
- 托盘新增 `CheckMenuItem("widget-clickthrough")`，点击后 `emit_to("main", "toggle-widget-clickthrough")`，由主窗口翻转设置并调用命令；`set_tray_language` 同步更新文案。

## 8. 移动端小组件设计（分阶段）

- **共享快照**：复用 `packages/core/src/store/widgetSnapshot.ts` 的 `buildMyDayWidgetSnapshot`，新增 `stats`（近 30 天完成统计）字段；返回 `{ dateISO, myDayCount, overdueCount, items[], stats }`，纯函数 + 单测。
- **快照落盘**：移动端 `mobileAdapter.onDbSaved` 继续写入 `files/dolatodo/widget-snapshot.json`，随后调用 `NativeModules.TodoWidgetBridge.refresh()` 触发即时刷新。
- **Android**：`TodoWidgetProvider` + RemoteViews 读取同一份 JSON（同进程可直接访问应用私有目录），按小组件高度显示 2/4/6 条今日任务；点击行通过 `dolatodo://task/<id>` 打开任务详情；`TodoWidgetModule` 暴露 `refresh()`。
- **iOS**：新增 `apps/mobile/ios/` WidgetKit target（需 macOS 生成），通过 App Group `group.com.dolatodo.app` 读取快照 JSON；Windows 无法构建验证。
- **Android P0 任务类组件**：
  - 快照新增 `locale` 与 `lists[{id,name}]`，供配置页选择目标清单。
  - `TodoAddWidgetProvider`：4×1 卡片，点击 `dolatodo://list/list:<id>?quickAdd=1`；列表页读取 `quickAdd=1` 自动展开 QuickAddBar。
  - `TodoStatsWidgetProvider`：读取 `stats.days`，用 Canvas 生成 30 天柱状图 Bitmap，经 `setImageViewBitmap` 渲染。
  - `TodoWidgetConfigActivity` + 子类：按 `appWidgetId` 保存 theme/listId/showMeta 到 `todo_widget_prefs`；`TodoWidgetProvider` 读取主题与显示配置。
  - provider 背景/文字色改为显式浅色/深色调色板，避免依赖 `values-night` 的全局资源。

## 9. 兼容与回滚

- 新增设置字段全部可选、带默认值；旧 `todo-data.json` 与旧小组件窗口不受影响。
- Rust 几何函数为纯函数，窗口行为异常时可通过设置面板关闭鼠标穿透/恢复普通层级。
- 移动端原生代码与 JS 快照解耦，未接入快照时组件显示空态，不影响主 App。
