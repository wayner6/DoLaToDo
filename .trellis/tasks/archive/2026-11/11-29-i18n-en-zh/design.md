# Technical Design: Cross-Platform EN / ZH-CN i18n

## 1. Architecture & Boundaries

Keep i18n **zero-dependency, strongly typed, and single-source-of-truth** inside `@dolatodo/core` so both React 18 (`apps/desktop`) and React 19 / Hermes (`apps/mobile`) share the exact same locale resolution, dictionary contract, and domain formatters without runtime library bloat or version conflicts.

```text
packages/core/src/i18n/
├── types.ts        # Locale ("en" | "zh-CN"), LanguageSetting ("system" | Locale), MessageKey
├── locale.ts       # resolveLocale(), setActiveLocale(), getActiveLocale(), detectRuntimeLocale()
├── zh-CN.ts        # Complete Simplified Chinese dictionary (as const / satisfies Record<...>)
├── en.ts           # Complete English dictionary (exact key parity enforced by TS)
└── index.ts        # t(key, params?, locale?), formatters, exports
```

### Why Zero-Dependency Typed Dictionary (vs. `i18next`)
- **Zero dependency duplication**: `apps/mobile` runs standalone `node_modules` (React 19) while root runs React 18; avoiding extra packages keeps Metro & Vite bundles lean and eliminates peer-dependency drift.
- **Compile-time safety**: Every `t("...")` key is checked by TypeScript against `MessageKey`; adding a key to `zh-CN.ts` without `en.ts` (or vice versa) immediately fails `tsc --noEmit`.
- **Simple interpolation**: Lightweight `{var}` template replacement (`t("tasks.deleteConfirm", { title })`) covers 100% of our strings cleanly.

---

## 2. Locale Resolution & Data Flow

### 2.1 Resolution Order
```text
Settings.language ("system" | "en" | "zh-CN")
   │
   ├─ "en" / "zh-CN" ──────────────────────────────► Resolved Locale
   └─ "system" ──► Platform OS locale string
                      ├─ Desktop: Tauri `get_system_locale()` (LC_ALL -> LC_MESSAGES -> LANG -> OS)
                      │           fallback to `navigator.language`
                      └─ Mobile:  `Intl.DateTimeFormat().resolvedOptions().locale`
                      │
                      └─ normalize: /^zh(?:\b|[-_])/i.test(raw) ? "zh-CN" : "en"
```

### 2.2 Critical Linux AppImage Detail
On Linux (AppImageHub's Ubuntu/Xvfb CI runner), WebKitGTK's `navigator.language` can occasionally differ from `LANG` / `LC_ALL` / `LC_MESSAGES` or return `"en-US"` / `"C"`.
1. In `apps/desktop/src-tauri/src/lib.rs`:
   - Add helper `detect_os_locale() -> Option<String>`:
     - On Unix/Linux: check env vars in POSIX precedence order `LC_ALL`, `LC_MESSAGES`, `LANG` (ignoring empty strings; treating `"C"` / `"POSIX"` as `"en"`).
     - On Windows/macOS: return `None` (WebView2 / WKWebView `navigator.language` reliably reflects OS display language; optionally read `LANG` env var if explicitly overridden for testing!).
   - Expose `#[tauri::command] fn get_system_locale() -> Option<String>`.
   - During Tauri `.setup()`, compute initial `is_zh = detect_os_locale().is_some_and(is_chinese_locale)` to build initial tray menu labels (`打开主界面` / `快速添加` / `退出` vs `Open DoLaToDo` / `Quick Add` / `Quit`), and store `TrayMenuHandles` in Tauri state so `#[tauri::command] fn set_tray_language(app, locale: String)` updates the tray `MenuItem` text live when the user switches language in Settings!
2. In `apps/desktop/src/App.tsx` (and `tauriAdapter.ts` / startup):
   - Fetch `api.getSystemLocale()` before/during `init()` and feed it into `setSystemLocaleOverride(...)` in `@dolatodo/core` so `resolveLocale("system")` is authoritative from the very first frame (zero Chinese flash on English Linux launch!).
   - Keep `document.documentElement.lang` synced with the active locale and invoke `api.setTrayLanguage(locale)` whenever active locale changes.

### 2.3 Reactive UI Updates (Desktop & Mobile)
- Create tiny thin hooks in each app:
  - `apps/desktop/src/lib/useI18n.ts`: reads `db.settings.language` from `useStore`, resolves `locale = resolveLocale(pref, systemLocale)`, keeps module-level `setActiveLocale(locale)` in sync, and returns `{ locale, t }`.
  - `apps/mobile/src/hooks/useI18n.ts`: reads `db.settings.language` from `useMobileStore`, resolves `locale = resolveLocale(pref)`, keeps `setActiveLocale(locale)` in sync, and returns `{ locale, t }`.
- Because both hooks subscribe to `db.settings.language` via Zustand, changing the language in Settings re-renders every subscribed component immediately with zero restart.

---

## 3. Core Domain Localization Contracts

| Core Module | Localization Strategy |
| :--- | :--- |
| `model.ts` | Add `LanguageSetting = "system" \| "en" \| "zh-CN"`, `DEFAULT_SETTINGS.language = "system"`. Add `displayListName(list, locale)` returning `t("list.defaultName", undefined, locale)` when `list.id === DEFAULT_LIST_ID && (list.name === "任务" \|\| list.name === "Tasks")`. Add locale-aware `getWeekStartOptions(locale)` & `weekStartsOnLabel(pref, locale)`. Keep `WEEK_START_OPTIONS` exported for compatibility. |
| `dates.ts` | `dueDateLabel(dueDate, locale?)`, `dueLabel(dueDate, dueTime, locale?)`, `dayLabel(iso, locale?)`, `reminderLabel(ts, locale?)`. In `en`: `"Today"`, `"Tomorrow"`, `"Yesterday"`, `"Nov 29, Sun"`, `"Nov 29, 2027"`. In `zh-CN`: preserve exact existing wording (`"今天"`, `"明天"`, `"昨天"`, `"11月29日, 周日"`, `"2027年11月29日, 周日"`). |
| `recurrence.ts` | `describeRecurrence(rule, locale?)` & `getWeekdayNames(locale?)`. In `en`: `"Daily"`, `"Weekdays"`, `"Weekly"`, `"Monthly"`, `"Yearly"`, `"Every 2 days"`, `"Every week on Mon, Wed"`. In `zh-CN`: preserve exact existing wording. |
| `views.ts` | `getSortOptions(locale?)`, `plannedRangeTitle(start, end, locale?)`, `sectionsForView(db, view, tasks, locale?)`, `headerInfo(db, view, locale?)`, `myDaySuggestionGroups(db, locale?)`. |
| `themes.ts` | Add `labelKey` or `themeLabel(item, locale?)` for all 14 `THEME_COLORS` and 14 `THEME_PRESETS`. |
| `syncClient.ts` | Translate status messages and thrown errors using `getActiveLocale()`. |
| `store.ts` | `normalizeDb` validates `language` (`"system" \| "en" \| "zh-CN"`, default `"system"`). Localize default group name (`"未命名分组"` / `"Untitled group"`), CSV export headers, and error/status messages via `getActiveLocale()`. |
| `widgetSnapshot.ts` | Pass `locale` (defaulting to `getActiveLocale()`) into `dueDateLabel` and default list fallback `"Tasks"` / `"任务"`. |

---

## 4. Desktop & Mobile UI Specifics

### Desktop (`apps/desktop`)
- `index.html`: change `<html lang="zh-CN">` to `<html lang="en">` (and update dynamically in `App.tsx` once locale resolves).
- `DateTimePicker.tsx`: import `{ enUS } from "react-day-picker/locale/en-US"` alongside `zhCN`; pick locale dynamically based on `locale === "zh-CN" ? zhCN : enUS`.
- `SettingsPage.tsx`: add **Language / 语言** section under General (or top of General) with radio/select options:
  - `Follow system` / `跟随系统` (`"system"`)
  - `English` (`"en"`)
  - `简体中文` (`"zh-CN"`)
  (Show language native names `English` and `简体中文` consistently in both locales so users who accidentally switch can always switch back!)
- `MigrationWizard.tsx` & `SyncDialog.tsx`: keep provider names (`坚果云 / Jianguoyun`, `Nextcloud`, `Synology / Custom`) and Azure Entra ID setup steps clear and accurate in both languages.

### Mobile (`apps/mobile`)
- Add nested Page Sheet route `apps/mobile/app/settings/language.tsx` (matching `week-start.tsx` and `auto-purge.tsx`, registered in `settings/_layout.tsx`), linked from `settings/index.tsx` under General.
- `DatePickerSheet.tsx` & `ReminderPickerSheet.tsx`:
  - Render lunar day labels (`getLunarDayLabel`) **only when `locale === "zh-CN"`**.
  - Format month header (`2026年11月` vs `Nov 2026`), weekday headers (`周日`..`周六` vs `Sun`..`Sat`), and Year/Month wheel options (`2026年` / `11月` vs `2026` / `Nov`) according to `locale`.
- `RepeatPickerSheet.tsx`: localize unit wheel (`天 / 周 / 月 / 年` vs `Days / Weeks / Months / Years`) and 7 weekday circles (`Sun`..`Sat` vs `周日`..`周六`).
- `SwipeableTaskCard.tsx`: localize swipe labels (`My Day` / `Remove`, `Move`, `Delete` vs `我的一天` / `移出`, `移动`, `删除`) and metadata (`My Day` vs `我的一天`).

---

## 5. Compatibility, Trade-Offs & Rollback

- **Backward compatibility**:
  - `settings.language` is optional on disk and defaults to `"system"` in `normalizeDb`. Older desktop/mobile versions ignore unknown fields in `settings`, and WebDAV `mergeDB` does not overwrite local `settings`.
  - All existing `@dolatodo/core` function signatures remain backward-compatible (`locale` parameter is optional and defaults to `getActiveLocale()`).
  - Existing unit tests that assert Chinese strings will keep passing by explicitly ensuring test default or testing both locales (important: verify what `getActiveLocale()` defaults to in Node/Vitest where OS locale might be `zh-CN` or `en-US` on CI Ubuntu runners! **Crucial CI detail**: GitHub Actions Ubuntu CI runs with `en_US.UTF-8`! So existing tests asserting Chinese strings MUST either set `setActiveLocale("zh-CN")` in test setup or pass `"zh-CN"` explicitly so CI doesn't break on Ubuntu!).
- **Trade-offs**:
  - Rust backend low-level I/O error strings (`storage.rs`, `crypto.rs`, `secret.rs`, `sync.rs`, `graph.rs`): switch error prefixes to English or pass `locale`? Better: keep Rust tray & locale detection fully bilingual in `lib.rs`, and localize user-facing error prefixes in Rust (`storage.rs`, `sync.rs`, `crypto.rs`, `secret.rs`, `graph.rs`) based on active locale (stored in a tiny `AtomicBool` `IS_ZH` in `lib.rs`, updated by `set_tray_language`!). That's only ~20 lines of Rust and guarantees zero Chinese error banners even on failures in English mode!
- **Rollback**: All changes are cleanly scoped to commits on `master`; reverting the feature commit(s) restores prior single-language state with zero data migration risk.
