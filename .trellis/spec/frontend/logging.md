# Logging & Observability Specification

> Executable logging contract shared across `@dolatodo/core`, Desktop (WebView + Rust/Tauri), Mobile (Expo/RN), and Agent Bridge (`dolatodo-mcp`).

---

## 1. Scope / Trigger

Apply this spec whenever adding or modifying:
- Error handling, catch blocks, startup/shutdown hooks, or background jobs
- Network/WebDAV/Microsoft Graph I/O, local storage/backups, or encryption paths
- CLI / MCP diagnostics (`apps/agent-bridge`)
- Any new Tauri command or platform adapter method

---

## 2. Signatures

### Core (`packages/core/src/logging/logger.ts`)
```ts
export type LogLevel = "debug" | "info" | "warn" | "error" | "silent";
export type ActiveLogLevel = Exclude<LogLevel, "silent">;

export interface LogEntry {
  timestamp: string; // ISO-8601 UTC
  level: ActiveLogLevel;
  scope: string;
  message: string;
  meta?: Record<string, unknown>;
}

export type LogSink = (entry: LogEntry) => void;

export function createLogger(scope: string): Logger;
export function configureLogger(options: { level?: LogLevel; sink?: LogSink }): void;
export function setLogLevel(level: LogLevel): void;
export function setLogSink(sink: LogSink): void;
export function resetLogger(): void;
export function redactLogText(text: string): string;
export function sanitizeLogMeta(meta?: Record<string, unknown>): Record<string, unknown> | undefined;
export function formatLogError(err: unknown): string;
export function formatLogLine(entry: LogEntry): string;
export function parseLogLevel(raw: string | undefined | null, fallback?: LogLevel): LogLevel;
```

### Desktop Rust (`apps/desktop/src-tauri/src/logging.rs`) & IPC (`apps/desktop/src/adapter/api.ts`)
```rust
pub(crate) fn set_app_dir(dir: PathBuf);
pub(crate) fn install_panic_hook();
pub(crate) fn info(app: Option<&AppHandle>, scope: &str, message: &str);
pub(crate) fn warn(app: Option<&AppHandle>, scope: &str, message: &str);
pub(crate) fn error(app: Option<&AppHandle>, scope: &str, message: &str);

#[tauri::command]
pub fn log_write(app: AppHandle, level: String, scope: String, message: String);

#[tauri::command]
pub fn log_file_path(app: AppHandle) -> String;
```
```ts
api.logWrite(level: string, scope: string, message: string): Promise<void>;
api.logFilePath(): Promise<string>;
```

### Agent Bridge (`apps/agent-bridge/src/logger.ts`)
```ts
export function initBridgeLogger(
  env?: Record<string, string | undefined>,
  stderr?: (line: string) => void,
): LogLevel;
export function createBridgeLogger(scope: string): Logger;
```

---

## 3. Contracts

### Canonical Line Format
- **TypeScript (`formatLogLine`)**: `[YYYY-MM-DDTHH:mm:ss.sssZ] [LEVEL] [scope] message {metaJson}`
- **Rust (`logging.rs`)**: `[YYYY-MM-DD HH:mm:ss.mmm] [LEVEL] [scope] message`
- **Scope naming**: dot-separated `layer.module` lowercase identifiers:
  - `core.store`, `core.sync`
  - `desktop.runtime`, `desktop.tray`, `desktop.sync`
  - `rust.startup`, `rust.runtime`, `rust.panic`, `rust.storage`, `rust.sync`
  - `mobile.storage`, `mobile.sync`, `mobile.notifications`
  - `bridge.cli`, `bridge.mcp`, `bridge.remote`

### Log Levels & Semantics

| Level | When to Use | Default Active |
| --- | --- | --- |
| `debug` | High-frequency or expected environment fallbacks (e.g. browser-preview IPC miss, haptics unavailable, detailed request traces) | Dev (`import.meta.env.DEV`) or `TODO_DEBUG=1` |
| `info` | Key lifecycle milestones (startup complete, sync finished, backup pruned) | Desktop/Mobile prod |
| `warn` | Recoverable degradation (tray/hotkey conflict, attachment sync failure, daily backup copy failed, WebDAV transient error) | All environments; forwarded to Desktop `logs/app.log` |
| `error` | Unhandled exception, corrupt `todo-data.json`, persistence failure, fatal runtime/panic | All environments; forwarded to Desktop `logs/app.log` |
| `silent` | Test isolation or explicit suppression | Opt-in only (`TODO_LOG_LEVEL=silent`) |

### Persistence, Rotation & Platform Routing
- **Desktop (Tauri)**:
  - Active file: `<app_data_dir>/logs/app.log` (Windows: `%APPDATA%\com.dolatodo.app\logs\app.log`; macOS: `~/Library/Application Support/com.dolatodo.app/logs/app.log`; Linux: `~/.local/share/com.dolatodo.app/logs/app.log`).
  - Rotation: thread-safe (`Mutex`) size rotation at **512 KB** (`app.log` → `app.log.1`), retaining at most 2 files (~1 MB ceiling). Never truncate-to-zero and discard recent diagnostics.
  - WebView bootstrap (`initDesktopLogger` in `apps/desktop/src/main.tsx`) forwards `warn`/`error` to `api.logWrite` and attaches global `window` `error` & `unhandledrejection` handlers.
- **Agent Bridge (CLI & MCP)**:
  - **MUST write strictly to `stderr`**, never `stdout`. MCP stdio transport owns `stdout` for JSON-RPC frames; a single stray log line on `stdout` breaks MCP clients.
  - Env vars: `TODO_LOG_LEVEL=debug|info|warn|error|silent` (highest priority), `TODO_DEBUG=1|true` (sets `debug`), default `warn`.
- **Mobile**:
  - Uses `@dolatodo/core` `createLogger(...)` writing to console/logcat (`adb logcat` inspection).

---

## 4. Validation & Redaction Matrix

| Threat / Condition | Required Behavior |
| --- | --- |
| URL with embedded credentials (`https://user:pass@host/path`) | Strip `user:pass@` → `https://host/path` in both TS (`redactLogText`) and Rust (`redact_sensitive`) |
| `Bearer <token>` or `Basic <base64>` in strings | Replace token payload with `[REDACTED]` |
| Sensitive metadata keys (`password`, `passphrase`, `secret`, `token`, `accessToken`, `refreshToken`, `authorization`, `cookie`, `apiKey`, `privateKey`, `credential`) | Recursively replace value with `"[REDACTED]"` |
| Multiline message / CR-LF injection (Rust file log) | Replace `\r` and `\n` with spaces so each entry remains strictly one line |
| Circular objects or deep nesting in `meta` | Cap depth at 4 (`"[MaxDepth]"`) and replace cycles with `"[Circular]"` |
| Oversized string payload | Truncate at 500 chars (TS meta) / 2000 chars (Rust line) with `...[truncated]` |
| Sink throws (disk full / IPC unavailable in browser preview) | Swallow inside logger — logging MUST NEVER crash or alter business control flow |

---

## 5. Good / Base / Bad Cases

- **Good**: `log.warn("WebDAV upload failed", { status: 401, url: cfg.url })` — scoped, structured, credentials stripped automatically, zero secrets in output.
- **Base**: Browser preview mode where Tauri IPC is absent — `api.logWrite(...).catch(() => {})` silently degrades while console still logs.
- **Bad**:
  - `console.log("Syncing with", url, password)` → leaks plaintext password and bypasses level/sink/redaction controls.
  - `process.stdout.write("debug: ...")` inside `apps/agent-bridge` → corrupts MCP stdio JSON-RPC stream.
  - Bare `.catch(() => {})` on persistence, corrupt-file recovery, or backup paths → hides silent data loss.

---

## 6. Tests Required

| Suite | File | Assertion Points |
| --- | --- | --- |
| Core logger | `packages/core/tests/logger.test.ts` | Level filtering & `silent` mode; URL credential + Bearer/Basic redaction; recursive sensitive-key redaction & circular handling; string truncation; sink error isolation; canonical formatting & `parseLogLevel` |
| Agent bridge logger | `apps/agent-bridge/tests/logger.test.ts` | Default `warn` level; stderr-only sink output; credential redaction; `TODO_DEBUG=1` and `TODO_LOG_LEVEL` precedence |
| Rust logger | `apps/desktop/src-tauri/src/logging.rs` (`#[cfg(test)]`) | URL + Bearer + Basic redaction; level normalization & newline stripping; structured line format; rotation creating `app.log.1` when size limit reached |

---

## 7. Wrong vs Correct

### Wrong
```ts
// Bypasses redaction, leaks credentials, pollutes MCP stdout, or swallows storage failures
console.error("Sync failed for", url, password, err);
await FileSystem.copyAsync({ from: DB_PATH, to: backupTarget }).catch(() => {});
```

### Correct
```ts
import { createLogger, formatLogError } from "@dolatodo/core";

const log = createLogger("mobile.storage");
await FileSystem.copyAsync({ from: DB_PATH, to: backupTarget }).catch((err) => {
  log.warn("Daily backup copy failed", { error: formatLogError(err) });
});
```
