# Implementation Plan: Issue #10 — Desktop Floating Widget Window

## Ordered Checklist

### Step 1: Core Model & i18n (`packages/core`)
- [ ] Add `DesktopWidgetPinMode`, `DesktopWidgetSettings`, `DEFAULT_DESKTOP_WIDGET_SETTINGS`, and `normalizeDesktopWidgetSettings` to `packages/core/src/domain/model.ts`.
- [ ] Wire `desktopWidget` normalization into `packages/core/src/store/store.ts` (`normalizeDb`).
- [ ] Add `zh-CN` and `en` i18n keys (`widget.*`, `settings.desktopWidget*`) in `packages/core/src/i18n/{zh-CN,en}.ts`.
- [ ] Add Vitest unit tests in `packages/core/tests/desktop-widget.test.ts`.

### Step 2: Rust Multi-Window Commands, Tray & Capabilities (`apps/desktop/src-tauri`)
- [ ] Update `apps/desktop/src-tauri/capabilities/default.json`: add `"widget"` window & `"core:window:allow-start-dragging"`.
- [ ] Update `apps/desktop/src-tauri/tauri.conf.json`: add `"macOSPrivateApi": true` under `app`.
- [ ] Update `apps/desktop/src-tauri/src/lib.rs`:
  - Add `open_widget_window`, `close_widget_window`, `set_widget_window_options`, `show_main_window` commands.
  - Add tray menu item `"widget"` (localized in `tray_labels` and `set_tray_language`).
  - Scope `on_window_event` per window label (`"main"` vs `"widget"`), emitting `widget:bounds` and `widget:closed`.
  - Add Rust unit tests for `sanitize_widget_size` and `tray_labels`.

### Step 3: Desktop Bridge, Sync Coordinator & Widget UI (`apps/desktop`)
- [ ] Extend `apps/desktop/src/adapter/api.ts` with `openWidgetWindow`, `closeWidgetWindow`, `setWidgetWindowOptions`, `showMainWindow`.
- [ ] Create `apps/desktop/src/components/widget/widgetProtocol.ts` (typed event names & payloads for `widget:state`, `widget:action`, `widget:bounds`).
- [ ] Create `apps/desktop/src/components/widget/DesktopWidget.tsx` (frameless translucent UI, view selector, pin-mode cycle, lock toggle, opacity control, task list with checkbox/star/click-to-open, quick-add input, open main window & close buttons).
- [ ] Update `apps/desktop/src/main.tsx` to route `?window=widget` to `<DesktopWidget />`.
- [ ] Update `apps/desktop/src/App.tsx` to:
  - Auto-open widget on startup when `settings.desktopWidget.enabled` is true.
  - Broadcast `widget:state` on DB/theme/locale changes & `widget:request-state`.
  - Handle `widget:action`, `widget:bounds` (debounced), `widget:closed`, and `toggle-desktop-widget` tray event.
- [ ] Update `apps/desktop/src/components/settings/SettingsPage.tsx` with Desktop Widget toggle, pin mode selector, and opacity slider.
- [ ] Add translucent widget styles to `apps/desktop/src/styles.css` (light/dark adaptive, `html[data-window="widget"]` transparent root).

### Step 4: Verification
- [ ] Run `npm run verify -- --coverage` (all TS checks, Vitest + coverage, builds, `cargo check`, `cargo test`).

---

# v2 优化执行计划

## Phase A：PC 外观与尺寸（P0）
- [x] `packages/core/src/domain/model.ts`：新增 sizePreset / themeMode / showCompleted / clickThrough 与常量、`matchDesktopWidgetSizePreset`、`resolveDesktopWidgetTheme`。
- [x] `packages/core/tests/desktop-widget.test.ts`：补齐新字段 normalize、尺寸档位匹配、夜间主题解析用例。
- [x] `widgetProtocol.ts`：复用 `updatePrefs`，新增托盘鼠标穿透事件常量。
- [x] `DesktopWidget.tsx`：设置面板（齿轮 + 右键）、尺寸/主题/模式/透明度/层级/锁定/已完成/穿透；密度自适应 class。
- [x] `SettingsPage.tsx`：新增尺寸档位、主题模式、显示已完成、鼠标穿透配置。
- [x] `styles.css`：面板、分段控件、密度紧凑样式、统计柱状图、时间轴、quickadd 样式。

## Phase B：列表体验（P0）
- [x] `packages/core/src/domain/views.ts`：新增 `widgetTaskSections(db, view, tasks, locale)`（平铺视图按 逾期/今天/明天/更晚/无日期 分桶；planned/all 复用 `sectionsForView`）并导出。
- [x] `DesktopWidget.tsx`：分组渲染 + 计数徽标 + 已完成折叠区 + 头部数量。
- [x] 单测覆盖分桶边界（今天/明天/无日期）。

## Phase C：新组件形态（P1）
- [x] `packages/core/src/domain/widgetStats.ts`：`buildCompletionStats(tasks, now, days=30)` + `buildTimelineBuckets` 纯函数 + 单测。
- [x] `DesktopWidget.tsx`：timeline / stats / quickadd 三种渲染分支。
- [x] 头部模式切换与设置面板联动；quickadd 默认 compact。

## Phase D：窗口行为（P1）
- [x] Rust：`clamp_widget_position` / `snap_widget_position` 纯函数 + 单测。
- [x] Rust：打开时位置校正、Moved 吸附（防重入）、`click_through` 应用、`Ctrl+Alt+W` 快捷键。
- [x] 托盘：`CheckMenuItem` 鼠标穿透开关 + 语言同步。
- [x] `App.tsx`：处理 `toggle-widget-clickthrough` / `toggle-desktop-widget`，持久化 `clickThrough` 并下发命令。
- [x] `api.ts`：扩展 width/height/clickThrough 选项字段。

## Phase E：移动端（P1，分环境推进）
- [x] `packages/core/src/store/widgetSnapshot.ts`：`buildMyDayWidgetSnapshot` 增加近 30 天 `stats` 字段 + 单测。
- [x] `mobileAdapter.onDbSaved`：写入快照后调用 `NativeModules.TodoWidgetBridge.refresh()`。
- [x] Android：config plugin（`plugins/withAndroidTodoWidget.js`）注入 Provider / RemoteViews / 原生刷新模块 / manifest receiver / MainApplication 注册。
- [x] Android 构建环境：安装 SDK 36 / build-tools 36 / NDK 27.1 / CMake 3.22.1 + 3.31.6，配置 MuMu adb；通过 `withAndroidCmakeVersion.js` 设置 `android.cmakeVersion=3.31.6` + `expo.android.cmakeObjectPathMax=128` 解决 Windows 长路径。
- [x] Android：`assembleDebug` + MuMu 模拟器安装成功；provider 注册/绑定、4 项快照渲染、JS 启动后原生刷新均验证通过。
- [x] Android P0：`TodoAddWidgetProvider`（4×1）、“近 30 天完成统计” `TodoStatsWidgetProvider`（Bitmap 柱状图）、每实例长按配置 `TodoWidgetConfigActivity`（主题/清单/显示清单与日期）。
- [x] 深链：新增 `/add` 快速添加页；添加任务组件跳转 `dolatodo://add?listId=<id>`，已在 MuMu 验证保存任务。
- [x] 原生刷新：`TodoWidgetModule.refresh()` 同时刷新列表 / 添加任务 / 统计三个 provider。
- [ ] iOS：WidgetKit target + App Group 读取；需 macOS/Xcode 构建验证（当前仓库无 `ios/` 工程）。
- [x] 文档：`mobile-widgets.md`（数据链路、构建环境、验证清单、prebuild 注意事项）。

## Verification Gate
- [x] `npm run verify -- --coverage`（TS/Vitest/coverage/build/cargo check/cargo test）全部通过。
- [x] Android：`expo prebuild` 从 plugin 重建 + `assembleDebug` 通过。
- [x] Android 运行时：MuMu 安装、provider 注册/绑定、快照渲染、JS 启动后原生刷新。
- [ ] 手动验收：桌面端尺寸/主题/模式切换、分组折叠、位置校正与吸附、快捷键、鼠标穿透恢复。
- [x] Android P0 运行时：添加任务组件配置清单并保存任务；统计组件柱状图；列表组件深色主题/显示开关；配置页状态栏与间距正常。
- [ ] iOS：需 macOS/Xcode 构建与真机验收。
