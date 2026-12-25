import { afterEach, describe, expect, it } from "vitest";
import { resetLogger } from "@dolatodo/core";
import { createBridgeLogger, initBridgeLogger } from "../src/logger";

describe("agent-bridge stderr logger", () => {
  afterEach(() => {
    resetLogger();
  });

  it("defaults to warn level and writes strictly to stderr sink", () => {
    const lines: string[] = [];
    const level = initBridgeLogger({}, (line) => lines.push(line));
    expect(level).toBe("warn");

    const log = createBridgeLogger("mcp");
    log.debug("hidden debug");
    log.info("hidden info");
    log.warn("visible warn", { url: "https://u:pw@dav.example.com/data.json" });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("[WARN] [bridge.mcp] visible warn");
    expect(lines[0]).toContain("https://dav.example.com/data.json");
    expect(lines[0]).not.toContain("u:pw@");
    expect(lines[0].endsWith("\n")).toBe(true);
  });

  it("supports TODO_DEBUG=1 and TODO_LOG_LEVEL overrides", () => {
    const lines: string[] = [];
    expect(initBridgeLogger({ TODO_DEBUG: "1" }, (l) => lines.push(l))).toBe("debug");
    createBridgeLogger("cli").debug("trace message");
    expect(lines).toHaveLength(1);

    expect(
      initBridgeLogger({ TODO_DEBUG: "1", TODO_LOG_LEVEL: "silent" }, (l) => lines.push(l)),
    ).toBe("silent");
    createBridgeLogger("cli").error("silenced");
    expect(lines).toHaveLength(1);
  });
});
