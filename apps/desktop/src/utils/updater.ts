import {
  GITHUB_LATEST_RELEASE_API,
  applyUpdateMirror,
  findLatestRelease,
  isGiteeUpdateEnabled,
  isUpdateAvailable,
  parseGitHubRelease,
  parseGiteeRelease,
  resolveUpdateMirrorUrl,
  selectReleaseAsset,
  type ReleaseAsset,
  type ReleaseInfo,
  type RuntimePlatform,
} from "@macrohard-todo/core";
import { api } from "../adapter/api";

export const DESKTOP_APP_VERSION =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.1.0";

export interface DesktopUpdateCheckResult {
  currentVersion: string;
  release: ReleaseInfo;
  hasUpdate: boolean;
  platform: RuntimePlatform;
  recommendedAsset: ReleaseAsset | null;
  checksumsAsset: ReleaseAsset | null;
}

const FALLBACK_PLATFORM: RuntimePlatform = {
  os: "windows",
  arch: "x64",
  installKind: "installer",
};

async function fetchGitHubRelease(mirrorUrl?: string): Promise<ReleaseInfo> {
  let raw: unknown;
  try {
    raw = await api.checkLatestRelease(mirrorUrl);
  } catch (err) {
    // 仅在非 Tauri 浏览器预览下回退到 fetch；Tauri 环境下保留真实网络/接口错误
    const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
    if (inTauri) throw err;
    const resp = await fetch(
      applyUpdateMirror(GITHUB_LATEST_RELEASE_API, mirrorUrl),
      {
        headers: { Accept: "application/vnd.github+json" },
      },
    );
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    raw = await resp.json();
  }
  const release = parseGitHubRelease(raw);
  if (!release) {
    throw new Error("Invalid GitHub release payload");
  }
  return release;
}

export async function checkForDesktopUpdate(
  mirrorSetting?: string,
): Promise<DesktopUpdateCheckResult> {
  let platform: RuntimePlatform = FALLBACK_PLATFORM;
  try {
    platform = await api.getRuntimePlatform();
  } catch {
    /* 浏览器预览模式使用默认平台 */
  }

  const sources = [
    () => fetchGitHubRelease(resolveUpdateMirrorUrl(mirrorSetting)),
  ];
  if (isGiteeUpdateEnabled(mirrorSetting)) {
    sources.unshift(async () => {
      const release = parseGiteeRelease(await api.checkGiteeRelease(), platform);
      if (!release) throw new Error("Gitee release is not ready");
      return release;
    });
  }
  const release = await findLatestRelease(sources, DESKTOP_APP_VERSION);

  const { recommended, checksums } = selectReleaseAsset(release.assets, platform);
  return {
    currentVersion: DESKTOP_APP_VERSION,
    release,
    hasUpdate: isUpdateAvailable(DESKTOP_APP_VERSION, release.version),
    platform,
    recommendedAsset: recommended,
    checksumsAsset: checksums,
  };
}
