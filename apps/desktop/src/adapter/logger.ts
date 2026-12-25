import {
  configureLogger,
  createConsoleSink,
  createLogger,
  formatLogError,
  type LogEntry,
} from "@dolatodo/core";
import { api } from "./api";

let initialized = false;

function formatForwardMessage(entry: LogEntry): string {
  if (!entry.meta || Object.keys(entry.meta).length === 0) {
    return entry.message;
  }
  try {
    return `${entry.message} ${JSON.stringify(entry.meta)}`;
  } catch {
    return entry.message;
  }
}

/**
 * Configure the shared core logger for the desktop WebView:
 * - Always logs to DevTools console.
 * - Forwards `warn` and `error` entries to the Rust rotating `logs/app.log`.
 * - Installs global uncaught error / unhandled rejection listeners.
 */
export function initDesktopLogger(): void {
  if (initialized) return;
  initialized = true;

  const consoleSink = createConsoleSink();
  const isDev = Boolean(import.meta.env?.DEV);

  configureLogger({
    level: isDev ? "debug" : "info",
    sink: (entry) => {
      consoleSink(entry);
      if (entry.level === "warn" || entry.level === "error") {
        void api
          .logWrite(entry.level, entry.scope, formatForwardMessage(entry))
          .catch(() => {
            /* Browser preview mode without Tauri IPC */
          });
      }
    },
  });

  if (typeof window !== "undefined") {
    const runtimeLog = createLogger("desktop.runtime");
    window.addEventListener("error", (event) => {
      runtimeLog.error("Uncaught window error", {
        message: event.message,
        source: event.filename,
        line: event.lineno,
        col: event.colno,
      });
    });
    window.addEventListener("unhandledrejection", (event) => {
      runtimeLog.error("Unhandled promise rejection", {
        reason: formatLogError(event.reason),
      });
    });
  }
}
