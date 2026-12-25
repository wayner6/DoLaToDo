import {
  configureLogger,
  createLogger,
  formatLogLine,
  parseLogLevel,
  type LogLevel,
} from "@dolatodo/core";

export type StderrWriter = (line: string) => void;

/**
 * Configure the shared core logger for `apps/agent-bridge` (CLI & MCP).
 *
 * CRITICAL: MCP stdio transport owns `process.stdout` for JSON-RPC framing.
 * All diagnostic logs MUST be emitted strictly to `stderr` (never `stdout`).
 *
 * Level resolution:
 * - `TODO_LOG_LEVEL=debug|info|warn|error|silent` (highest priority)
 * - `TODO_DEBUG=1` or `true` -> `debug`
 * - Default: `warn`
 */
export function initBridgeLogger(
  env: Record<string, string | undefined> = process.env,
  stderr: StderrWriter = (text) => process.stderr.write(text),
): LogLevel {
  const debugEnabled =
    env.TODO_DEBUG === "1" || env.TODO_DEBUG?.toLowerCase() === "true";
  const fallback: LogLevel = debugEnabled ? "debug" : "warn";
  const level = parseLogLevel(env.TODO_LOG_LEVEL, fallback);

  configureLogger({
    level,
    sink: (entry) => {
      stderr(`${formatLogLine(entry)}\n`);
    },
  });

  return level;
}

export function createBridgeLogger(scope: string) {
  return createLogger(`bridge.${scope}`);
}
