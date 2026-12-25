import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkVersionConsistency,
  extractChangelogSection,
  isPrereleaseVersion,
  parseCargoLockVersion,
  parseCargoTomlVersion,
  parseMobileAppConfigVersion,
} from "../scripts/check-release.mjs";

const rootDir = resolve(__dirname, "..");

describe("release consistency & changelog tooling", () => {
  it("verifies all workspace manifests, Cargo.lock, and CHANGELOG.md stay in lockstep", () => {
    const result = checkVersionConsistency(rootDir);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.version).toMatch(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
    expect(Object.keys(result.versions)).toHaveLength(9);
    expect(result.changelogBody).toBeTruthy();
  });

  it("rejects a mismatched release tag", () => {
    const result = checkVersionConsistency(rootDir, "v99.99.99");
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes("does not match workspace version"))).toBe(
      true,
    );
  });

  it("detects prerelease tags accurately", () => {
    expect(isPrereleaseVersion("v0.3.0-beta.1")).toBe(true);
    expect(isPrereleaseVersion("0.3.0-rc.2")).toBe(true);
    expect(isPrereleaseVersion("v0.2.2")).toBe(false);
    expect(isPrereleaseVersion("invalid")).toBe(false);
  });

  it("parses Cargo.toml, Cargo.lock, and mobile app.config.ts versions", () => {
    expect(
      parseCargoTomlVersion('[package]\nname = "dolatodo"\nversion = "1.2.3"\n[dependencies]\nfoo = "0.1"'),
    ).toBe("1.2.3");
    expect(
      parseCargoLockVersion('[[package]]\nname = "other"\nversion = "9.9.9"\n\n[[package]]\nname = "dolatodo"\nversion = "1.2.3"\n'),
    ).toBe("1.2.3");
    expect(parseMobileAppConfigVersion('export default { name: "App", version: "1.2.3" };')).toBe(
      "1.2.3",
    );
  });

  it("extracts the exact CHANGELOG section body without leaking adjacent versions", () => {
    const sample = [
      "# Changelog",
      "",
      "## [0.2.2] - 2026-12-03",
      "",
      "Hotfix summary.",
      "",
      "### Fixed",
      "- Fix crash",
      "",
      "## [0.2.1] - 2026-12-02",
      "",
      "Older release.",
    ].join("\n");

    const body = extractChangelogSection(sample, "v0.2.2");
    expect(body).toContain("Hotfix summary.");
    expect(body).toContain("- Fix crash");
    expect(body).not.toContain("Older release.");
    expect(extractChangelogSection(sample, "v0.9.9")).toBeNull();
  });
});
