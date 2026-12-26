import { describe, expect, it } from "vitest";
import {
  AUTO_UPDATE_CHECK_INTERVAL_MS,
  DEFAULT_UPDATE_MIRROR_URL,
  applyUpdateMirror,
  resolveUpdateMirrorUrl,
  compareSemver,
  extractReleaseNotes,
  downloadFromFastest,
  fastestUrl,
  findLatestRelease,
  formatAssetSize,
  isGiteeUpdateEnabled,
  isUpdateAvailable,
  isVersionSkipped,
  normalizeDb,
  normalizeVersion,
  parseGitHubRelease,
  parseGiteeRelease,
  parseSemver,
  parseSha256Sums,
  releaseDownloadUrls,
  selectReleaseAsset,
  shouldAutoCheckUpdate,
  type ReleaseAsset,
  type ReleaseInfo,
} from "../src";

const SAMPLE_ASSETS: ReleaseAsset[] = [
  {
    name: "DoLaToDo_0.3.0_android.apk",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_android.apk",
    size: 45_000_000,
  },
  {
    name: "DoLaToDo_0.3.0_ios_unsigned.ipa",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_ios_unsigned.ipa",
    size: 28_000_000,
  },
  {
    name: "DoLaToDo_0.3.0_windows_x64_portable.zip",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_windows_x64_portable.zip",
    size: 5_200_000,
  },
  {
    name: "DoLaToDo_0.3.0_aarch64.dmg",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_aarch64.dmg",
    size: 7_500_000,
  },
  {
    name: "DoLaToDo_0.3.0_x64.dmg",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_x64.dmg",
    size: 8_100_000,
  },
  {
    name: "DoLaToDo_0.3.0_amd64.AppImage",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_amd64.AppImage",
    size: 72_000_000,
  },
  {
    name: "DoLaToDo_0.3.0_amd64.deb",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_amd64.deb",
    size: 6_900_000,
  },
  {
    name: "DoLaToDo_0.3.0_x64-setup.exe",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_x64-setup.exe",
    size: 4_800_000,
  },
  {
    name: "SHA256SUMS.txt",
    downloadUrl: "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/SHA256SUMS.txt",
    size: 980,
  },
];

describe("updater core", () => {
  it("compares SemVer versions including v-prefix and prereleases", () => {
    expect(normalizeVersion(" v0.3.0 ")).toBe("0.3.0");
    expect(parseSemver("not-a-ver")).toBeNull();
    expect(compareSemver("0.3.0", "0.2.3")).toBeGreaterThan(0);
    expect(compareSemver("v0.2.3", "0.2.3")).toBe(0);
    expect(compareSemver("0.3.0-beta.1", "0.3.0")).toBeLessThan(0);
    expect(compareSemver("0.3.0", "0.3.0-rc.1")).toBeGreaterThan(0);
    expect(compareSemver("0.3.0-beta.2", "0.3.0-beta.10")).toBeLessThan(0);
    expect(compareSemver("0.3.0-alpha.1", "0.3.0-beta.1")).toBeLessThan(0);
    expect(compareSemver("0.3.0-1", "0.3.0-alpha")).toBeLessThan(0);
    expect(compareSemver("0.3.0-alpha", "0.3.0-1")).toBeGreaterThan(0);
    expect(compareSemver("0.3.0-alpha", "0.3.0-alpha.1")).toBeLessThan(0);
    expect(compareSemver("0.3.0-alpha.1", "0.3.0-alpha")).toBeGreaterThan(0);
    expect(compareSemver("bad", "bad")).toBe(0);
    expect(compareSemver("bad", "0.1.0")).toBeLessThan(0);
    expect(compareSemver("0.1.0", "bad")).toBeGreaterThan(0);
    expect(compareSemver("1.0.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareSemver("0.2.4", "0.2.3")).toBeGreaterThan(0);
    expect(isUpdateAvailable("0.2.3", "v0.3.0")).toBe(true);
    expect(isUpdateAvailable("0.3.0", "0.3.0")).toBe(false);
    expect(isUpdateAvailable("0.3.0", "0.2.3")).toBe(false);
  });

  it("parses GitHub release payloads and rejects malformed input", () => {
    expect(parseGitHubRelease(null)).toBeNull();
    expect(parseGitHubRelease({})).toBeNull();
    expect(parseGitHubRelease({ tag_name: "invalid" })).toBeNull();

    const parsed = parseGitHubRelease({
      tag_name: "v0.3.0",
      name: "DoLaToDo v0.3.0",
      html_url: "https://github.com/wayner6/DoLaToDo/releases/tag/v0.3.0",
      published_at: "2026-12-08T00:00:00Z",
      body: "## 本次更新\n\n- 新增桌面小组件\n\n## 安装包说明\n\n- Windows",
      prerelease: false,
      assets: [
        null,
        { name: "bad.exe", browser_download_url: "http://insecure.example/a", size: 1 },
        {
          name: "DoLaToDo_0.3.0_x64-setup.exe",
          browser_download_url:
            "https://github.com/wayner6/DoLaToDo/releases/download/v0.3.0/DoLaToDo_0.3.0_x64-setup.exe",
          size: 4800000,
        },
      ],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.version).toBe("0.3.0");
    expect(parsed?.assets).toHaveLength(1);
    expect(extractReleaseNotes(parsed!.body)).toBe("- 新增桌面小组件");
    expect(extractReleaseNotes("")).toBe("");
    expect(extractReleaseNotes("- Plain note")).toBe("- Plain note");

    const fallbackUrl = parseGitHubRelease({
      tag_name: "v0.3.1",
      html_url: "http://not-https",
    });
    expect(fallbackUrl?.htmlUrl).toContain("/releases/tag/v0.3.1");
    expect(fallbackUrl?.name).toBe("v0.3.1");
  });

  it("selects the right release asset for every platform and install kind", () => {
    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "windows", arch: "x64", installKind: "installer" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_x64-setup.exe");

    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "windows", arch: "x64", installKind: "portable" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_windows_x64_portable.zip");

    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "macos", arch: "arm64", installKind: "dmg" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_aarch64.dmg");

    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "macos", arch: "x64", installKind: "dmg" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_x64.dmg");

    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "linux", arch: "x64", installKind: "appimage" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_amd64.AppImage");

    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "linux", arch: "x64", installKind: "deb" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_amd64.deb");

    expect(
      selectReleaseAsset(SAMPLE_ASSETS, { os: "android", arch: "arm64", installKind: "apk" })
        .recommended?.name,
    ).toBe("DoLaToDo_0.3.0_android.apk");

    const ios = selectReleaseAsset(SAMPLE_ASSETS, {
      os: "ios",
      arch: "arm64",
      installKind: "ipa",
    });
    expect(ios.recommended?.name).toBe("DoLaToDo_0.3.0_ios_unsigned.ipa");
    expect(ios.checksums?.name).toBe("SHA256SUMS.txt");
  });

  it("parses SHA256SUMS.txt accurately", () => {
    const hashA = "a".repeat(64);
    const hashB = "B".repeat(64);
    const sums = parseSha256Sums(
      `# comment\n${hashA}  DoLaToDo_0.3.0_x64-setup.exe\n${hashB} *DoLaToDo_0.3.0_android.apk\ninvalid line\n`,
    );
    expect(sums.get("DoLaToDo_0.3.0_x64-setup.exe")).toBe(hashA);
    expect(sums.get("DoLaToDo_0.3.0_android.apk")).toBe("b".repeat(64));
    expect(sums.size).toBe(2);
  });

  it("enforces 24h auto-check throttle, skip-version, size formatting, and normalizeDb defaults", () => {
    const now = 1_750_000_000_000;
    expect(shouldAutoCheckUpdate({ autoCheckUpdates: false }, now)).toBe(false);
    expect(shouldAutoCheckUpdate({ autoCheckUpdates: true }, now)).toBe(true);
    expect(
      shouldAutoCheckUpdate(
        { autoCheckUpdates: true, lastUpdateCheckAt: now - 1000 },
        now,
      ),
    ).toBe(false);
    expect(
      shouldAutoCheckUpdate(
        {
          autoCheckUpdates: true,
          lastUpdateCheckAt: now - AUTO_UPDATE_CHECK_INTERVAL_MS,
        },
        now,
      ),
    ).toBe(true);

    expect(isVersionSkipped({}, "0.3.0")).toBe(false);
    expect(isVersionSkipped({ skippedUpdateVersion: "v0.3.0" }, "0.3.0")).toBe(
      true,
    );
    expect(isVersionSkipped({ skippedUpdateVersion: "0.2.9" }, "0.3.0")).toBe(
      false,
    );

    expect(formatAssetSize(0)).toBe("");
    expect(formatAssetSize(512)).toBe("512 B");
    expect(formatAssetSize(2048)).toBe("2.0 KB");
    expect(formatAssetSize(5 * 1024 * 1024)).toBe("5.0 MB");

    const db = normalizeDb({});
    expect(db.settings.autoCheckUpdates).toBe(true);
    expect(db.settings.lastUpdateCheckAt).toBeUndefined();
    expect(db.settings.skippedUpdateVersion).toBeUndefined();

    const dbCustom = normalizeDb({
      settings: {
        ...db.settings,
        autoCheckUpdates: false,
        lastUpdateCheckAt: now,
        skippedUpdateVersion: " 0.3.0 ",
      },
    });
    expect(dbCustom.settings.autoCheckUpdates).toBe(false);
    expect(dbCustom.settings.lastUpdateCheckAt).toBe(now);
    expect(dbCustom.settings.skippedUpdateVersion).toBe("0.3.0");
  });

  it("applies HTTPS update mirror prefixes and ignores empty or non-HTTPS values", () => {
    const raw =
      "https://github.com/wayner6/DoLaToDo/releases/download/v0.5.0/DoLaToDo_0.5.0_x64-setup.exe";
    expect(resolveUpdateMirrorUrl(undefined)).toBe(DEFAULT_UPDATE_MIRROR_URL);
    expect(resolveUpdateMirrorUrl("")).toBe(DEFAULT_UPDATE_MIRROR_URL);
    expect(resolveUpdateMirrorUrl("direct")).toBeUndefined();
    expect(resolveUpdateMirrorUrl("https://custom.example/")).toBe(
      "https://custom.example/",
    );
    expect(applyUpdateMirror(raw, undefined)).toBe(raw);
    expect(applyUpdateMirror(raw, "")).toBe(raw);
    expect(applyUpdateMirror(raw, "direct")).toBe(raw);
    expect(applyUpdateMirror(raw, "http://insecure.example/")).toBe(raw);
    expect(applyUpdateMirror(raw, "https://gh-proxy.com")).toBe(
      `https://gh-proxy.com/${raw}`,
    );
    expect(applyUpdateMirror(raw, DEFAULT_UPDATE_MIRROR_URL)).toBe(
      `${DEFAULT_UPDATE_MIRROR_URL}${raw}`,
    );
  });

  const WINDOWS = { os: "windows", arch: "x64", installKind: "installer" } as const;
  const giteeAsset = (name: string) => ({
    name,
    browser_download_url: `https://gitee.com/me/app/releases/download/v0.8.0/${name}`,
  });

  it("uses a Gitee release only when everything this platform needs is uploaded", () => {
    const parse = (names: string[], extra = {}) =>
      parseGiteeRelease(
        { tag_name: "v0.8.0", body: "notes", assets: names.map(giteeAsset), ...extra },
        WINDOWS,
        "me/app",
      );
    const all = ["DoLaToDo_0.8.0_x64-setup.exe", "SHA256SUMS.txt"];
    expect(parse(all)?.htmlUrl).toBe("https://gitee.com/me/app/releases/tag/v0.8.0");
    expect(parse(all.slice(0, 1))).toBeNull();
    expect(parse(["DoLaToDo_0.8.0_android.apk", "SHA256SUMS.txt"])).toBeNull();
    expect(parse(all, { prerelease: true })).toBeNull();
  });

  it("lists Gitee only in automatic mode", () => {
    const urls = (setting?: string, repo = "me/app") =>
      releaseDownloadUrls("v0.8.0", "a.exe", setting, repo).map((u) => new URL(u).host);
    const proxy = new URL(DEFAULT_UPDATE_MIRROR_URL).host;
    expect(urls()).toEqual(["gitee.com", "github.com", proxy]);
    expect(urls("", "")).toEqual(["github.com", proxy]);
    expect(urls("direct")).toEqual(["github.com"]);
    expect(urls("https://custom.example/")).toEqual(["github.com", "custom.example"]);
    expect(isGiteeUpdateEnabled("direct", "me/app")).toBe(false);
  });

  it("takes the first source with an update and never trusts a lagging one", async () => {
    const release = (version: string) => ({ version }) as ReleaseInfo;
    const after = (ms: number, version: string) => async () => {
      await new Promise((r) => setTimeout(r, ms));
      return release(version);
    };
    const fail = (message: string) => () => Promise.reject(new Error(message));
    const never = () => new Promise<ReleaseInfo>(() => {});

    // 有新版本就不等卡住的源
    expect((await findLatestRelease([after(1, "0.8.0"), never], "0.7.6")).version).toBe("0.8.0");
    // Gitee 还停在旧版本时，以较慢的 GitHub 为准
    expect(
      (await findLatestRelease([after(1, "0.7.6"), after(20, "0.8.0")], "0.7.6")).version,
    ).toBe("0.8.0");
    expect((await findLatestRelease([fail("gitee"), after(1, "0.7.6")], "0.7.6")).version).toBe(
      "0.7.6",
    );
    await expect(findLatestRelease([fail("gitee"), fail("github")], "0.7.6")).rejects.toThrow(
      "github",
    );
  });

  it("picks the first reachable download and falls back to the last one", async () => {
    const probe = async (url: string) => {
      if (url === "blocked") throw new Error("timeout");
      await new Promise((r) => setTimeout(r, url === "slow" ? 30 : 1));
    };
    expect(await fastestUrl(["blocked", "slow", "fast"], probe)).toBe("fast");
    expect(await fastestUrl(["blocked", "blocked"], probe)).toBe("blocked");
  });

  it("switches to the next source when a download breaks, but not after cancelling", async () => {
    const probe = async (url: string) => {
      await new Promise((r) => setTimeout(r, url === "fast" ? 1 : 20));
    };
    const tried: string[] = [];
    const failOn = (...broken: string[]) => async (url: string) => {
      tried.push(url);
      if (broken.includes(url)) throw new Error(`${url} broke`);
      return url;
    };
    expect(await downloadFromFastest(["slow", "fast"], probe, failOn("fast"))).toBe("slow");
    expect(tried).toEqual(["fast", "slow"]);
    await expect(
      downloadFromFastest(["slow", "fast"], probe, failOn("fast", "slow")),
    ).rejects.toThrow("slow broke");

    tried.length = 0;
    const controller = new AbortController();
    await expect(
      downloadFromFastest(
        ["slow", "fast"],
        probe,
        async (url) => {
          tried.push(url);
          controller.abort();
          throw new Error("cancelled");
        },
        controller.signal,
      ),
    ).rejects.toThrow("cancelled");
    expect(tried).toEqual(["fast"]);
  });
});
