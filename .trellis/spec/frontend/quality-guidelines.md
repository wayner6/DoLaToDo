# Quality Guidelines

> Code quality standards for this project.

---

## Commands

| Check | Command |
|---|---|
| TypeScript | `npx tsc --noEmit -p packages/core/tsconfig.json` and `npx tsc --noEmit` |
| Unit & integration tests | `npm test` (`npm run test:watch` while developing) |
| Coverage gate & report | `npm run test:coverage` (progressive thresholds on `packages/core/src/{domain,sync,logging}/**/*.ts`; see [testing.md](./testing.md)) |
| Release consistency check | `npm run check:release` (verifies 8 manifests + `Cargo.lock` + `CHANGELOG.md`) |
| Full local preflight | `npm run verify` (all TS checks, Vitest, builds, Rust check & tests) |
| Rust check & tests | `cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml` and `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --lib` |
| Frontend build | `npm run build` |
| Installer | `npm run tauri build` (NSIS, currentUser) |
| Dev (hot reload) | `npm run tauri dev` |

Do not re-package the installer for every UI tweak — use `tauri dev`; build only at milestones.

---

## Required Patterns

- Pure logic in `packages/core/src/` with Vitest coverage under `packages/core/tests/` for merge/recurrence/date boundaries.
- All persistence through `useStore.commit`; all desktop I/O through `apps/desktop/src/adapter/api.ts`.
- Soft delete + `updatedAt`/`updatedBy` on every entity write.
- Design tokens in `styles.css`; no hard-coded hex values in components (data-driven colors excepted).
- New user-facing strings MUST be localized in both `packages/core/src/i18n/zh-CN.ts` and `en.ts` (and `crate::msg(zh, en)` in Rust); code and comments in English or Chinese matching the file (see [i18n.md](./i18n.md)).
- Optional desktop OS integrations during Tauri `.setup()` (global shortcuts, system tray, titlebar theming) MUST degrade gracefully via `logging::warn` / `log_startup_issue` (writes to rotating `%APPDATA%\com.dolatodo.app\logs\app.log`) instead of bubbling `?` errors; only intercept `CloseRequested` to hide-to-tray when `tray_by_id("main-tray").is_some()`.
- Tauri 2 multi-window creation/management commands (`WebviewWindowBuilder::new(...).build()`, `close`, option updates) MUST be declared `async fn` — running them synchronously blocks Windows WebView2's COM STA thread and leaves the newly created window permanently blank. Secondary windows (e.g. `"widget"`) MUST follow the single-writer pattern: `"main"` remains the sole writer to `todo-data.json` and broadcasts state via events (`widget:state`), while secondary windows emit intent events (`widget:action`) back to `"main"`.
- Structured logging MUST go through `@dolatodo/core` (`createLogger`), Rust `logging::{info,warn,error}`, or `apps/agent-bridge/src/logger.ts` (`stderr`-only) — see [logging.md](./logging.md).

---

## Forbidden Patterns

- **Microsoft assets**: no Microsoft To Do icons, images, logos, or the “Microsoft To Do” name in the product. UI may be inspired by it; assets must be original or open-source (lucide, our SVG backgrounds).
- Secrets in `DB` or `localStorage`: WebDAV/Graph credentials go to Windows Credential Manager (`secret.rs`).
- Direct `invoke(...)` in components; use `api.ts`.
- Mutating Zustand state in place.
- `any` and unsafe casts (see `type-safety.md`).
- Blocking the UI thread with large base64 work without a size guard (theme images warn above 12 MB).
- Removing the fixed bottom `QuickAdd` or showing it on the Completed page.
- Adding explanatory/footnote hint paragraphs under settings items, toggles, or option lists (e.g. `styles.hint` captions below selection cards); keep labels and option names self-explanatory.
- Propagating `?` errors from optional OS hooks inside Tauri `.setup()` (`apps/desktop/src-tauri/src/lib.rs`): Windows Release builds use `windows_subsystem = "windows"`, so any `.setup()` error silently flashes the main window and terminates with no UI/console error (e.g., when another app like QQ already holds `Ctrl+Alt+T`).
- Creating or managing secondary Tauri windows inside synchronous `#[tauri::command] fn` handlers (deadlocks Windows WebView2 STA thread and causes blank windows) or calling `save_db` from secondary windows (causes multi-window write races).
- Logging raw credentials, tokens, or unredacted URLs, using raw `console.*` in core/bridge production paths, or writing any diagnostic log to `stdout` in `apps/agent-bridge` (breaks MCP stdio framing; see [logging.md](./logging.md)).
- Swallowing persistence, corrupt-file recovery, or backup failures with empty `.catch(() => {})`.

---

## Testing Requirements

Full executable testing standard, naming rules, and progressive coverage gate live in [testing.md](./testing.md). Follow the 4-layer testing cadence (write tests alongside feature/bugfix code in the same commit/PR — never defer unit/integration tests until release):

1. **Static checks (continuous / every PR)**: `tsc` (including `packages/core/tsconfig.json` without DOM) and `cargo check`.
2. **Unit tests (write during coding, run on every PR)**:
   - Pure logic in `packages/core/src/` (merge, recurrence, sync state machine, search, import, date boundaries, i18n, widget snapshot, crypto envelope) MUST have Vitest coverage under `packages/core/tests/`.
   - Bug fixes in core/store/bridge/Rust should add a regression test reproducing the bug before or alongside the fix.
   - Use deterministic inputs (`vi.useFakeTimers()` when date/time sensitive, `beforeEach` store reset, mocks only at I/O boundaries).
3. **Integration & cross-platform contract tests (write when wiring modules, run on every PR)**:
   - Desktop store behavior (`apps/desktop/tests/`) and agent-bridge CLI/MCP/WebDAV flows (`apps/agent-bridge/tests/`).
   - Rust pure/filesystem/crypto logic (`apps/desktop/src-tauri/src/{crypto,storage}.rs`) MUST stay covered by `#[cfg(test)]` and pass `cargo test --lib`.
   - Any change to MHT1 encryption (`cryptoSpec.ts`, `crypto.rs`, `mobileCrypto.ts`) MUST keep the shared golden vector in `tests/fixtures/mht1-golden-vector.json` passing on both Rust and TypeScript (`tests/crypto-golden.test.ts`).
   - Data-model changes require updating `normalizeDb`, testing backward compatibility with legacy `todo-data.json` shapes, and preserving `mergeDB` LWW invariants.
4. **Pre-release E2E / smoke verification (before tagging a release)**:
   - **Desktop (Windows)**: launch built app or `tauri dev` (with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` when driving via CDP; keep temporary scripts/screenshots in gitignored `.test-artifacts/`), verify cold start, list/task CRUD, smart views, theme/dark mode, EN/ZH switch, WebDAV sync, and restart persistence.
   - **Android (when mobile changed)**: install APK on device/emulator via `adb`, verify launch, task CRUD, WebDAV sync, dark/light theme via `screencap` + `adb logcat` error check.

---

## Code Review Checklist

- [ ] `npm run verify` (or `tsc`, `vitest --coverage`, `check:release`, and `cargo check` / `cargo test --lib`) passes
- [ ] New pure logic / bug fixes include corresponding unit or integration tests in the same change
- [ ] Logging follows [logging.md](./logging.md) (no raw secrets/credentials, no `stdout` logs in `agent-bridge`, no silent persistence `.catch(() => {})`)
- [ ] New persisted fields handled by `normalizeDb` and `mergeDB`
- [ ] Any MHT1 crypto change passes `tests/crypto-golden.test.ts` and Rust `crypto::tests`
- [ ] No secrets in the document; no Microsoft assets
- [ ] Fixed bottom add bar present on all pages except Completed
- [ ] Theme/background behavior verified on a list and at least one smart view (if touched)
- [ ] Both `en` and `zh-CN` UI strings render with no hardcoded Chinese leaks; dark mode contrast OK
