import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureLogger,
  createLogger,
  formatLogError,
  formatLogLine,
  getLogLevel,
  parseLogLevel,
  redactLogText,
  resetLogger,
  sanitizeLogMeta,
  setLogLevel,
  setLogSink,
  type LogEntry,
} from "@dolatodo/core";

describe("core structured logger", () => {
  beforeEach(() => {
    resetLogger();
  });

  afterEach(() => {
    resetLogger();
    vi.restoreAllMocks();
  });

  it("filters entries below active log level and supports silent mode", () => {
    const captured: LogEntry[] = [];
    configureLogger({ level: "warn", sink: (entry) => captured.push(entry) });

    const log = createLogger("sync.webdav");
    log.debug("debug ignored");
    log.info("info ignored");
    log.warn("slow response", { status: 429 });
    log.error("upload failed", { status: 500 });

    expect(captured).toHaveLength(2);
    expect(captured[0].level).toBe("warn");
    expect(captured[0].scope).toBe("sync.webdav");
    expect(captured[1].level).toBe("error");

    setLogLevel("silent");
    expect(getLogLevel()).toBe("silent");
    log.error("suppressed");
    expect(captured).toHaveLength(2);
  });

  it("redacts embedded URL credentials and Bearer/Basic tokens in text", () => {
    expect(
      redactLogText("GET https://alice:s3cr3t@dav.jianguoyun.com/dav/todo/data.json failed"),
    ).toBe("GET https://dav.jianguoyun.com/dav/todo/data.json failed");

    expect(
      redactLogText("Header Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def"),
    ).toBe("Header Authorization: Bearer [REDACTED]");

    expect(redactLogText("Header Authorization: Basic dXNlcjpwYXNz")).toBe(
      "Header Authorization: Basic [REDACTED]",
    );
  });

  it("recursively redacts sensitive metadata keys and handles circular objects", () => {
    const circular: Record<string, unknown> = {
      url: "https://bob:pw123@example.com/dav",
      password: "raw-password",
      nested: {
        accessToken: "tok-123",
        passphrase: "my-e2e-passphrase",
        safeCount: 42,
      },
    };
    circular.self = circular;

    const clean = sanitizeLogMeta(circular);
    expect(clean?.url).toBe("https://example.com/dav");
    expect(clean?.password).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).accessToken).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).passphrase).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>).safeCount).toBe(42);
    expect(clean?.self).toBe("[Circular]");
  });

  it("truncates overly long string values and sanitizes Error objects", () => {
    const long = "x".repeat(600);
    const meta = sanitizeLogMeta({
      long,
      err: new TypeError("Failed to fetch https://user:secret@dav.example.com/"),
    });
    expect(String(meta?.long)).toContain("...[truncated]");
    expect(meta?.err).toBe("TypeError: Failed to fetch https://dav.example.com/");
    expect(formatLogError("plain https://u:p@host/x")).toBe("plain https://host/x");
  });

  it("never throws when sink fails", () => {
    setLogSink(() => {
      throw new Error("disk full");
    });
    const log = createLogger("storage");
    expect(() => log.error("write failed")).not.toThrow();
  });

  it("formats canonical single-line log entries and parses log levels safely", () => {
    const line = formatLogLine({
      timestamp: "2026-12-07T03:00:00.000Z",
      level: "warn",
      scope: "desktop.tray",
      message: "tray unavailable",
      meta: { retries: 1 },
    });
    expect(line).toBe(
      '[2026-12-07T03:00:00.000Z] [WARN] [desktop.tray] tray unavailable {"retries":1}',
    );

    expect(parseLogLevel("DEBUG")).toBe("debug");
    expect(parseLogLevel("silent")).toBe("silent");
    expect(parseLogLevel("verbose", "warn")).toBe("warn");
    expect(parseLogLevel(undefined, "error")).toBe("error");
  });

  it("redacts URL credentials when username is an email or password contains @", () => {
    expect(
      redactLogText(
        "Request failed for https://alice@example.com:p@ssword!@dav.jianguoyun.com/dav/data.json?a=1",
      ),
    ).toBe("Request failed for https://dav.jianguoyun.com/dav/data.json?a=1");
  });
});
