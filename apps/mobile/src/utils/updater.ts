import { Alert, Linking, Platform } from "react-native";
import Constants from "expo-constants";
import {
  GITHUB_LATEST_RELEASE_API,
  applyUpdateMirror,
  extractReleaseNotes,
  fastestUrl,
  findLatestRelease,
  giteeLatestReleaseApi,
  isGiteeUpdateEnabled,
  isUpdateAvailable,
  parseGitHubRelease,
  parseGiteeRelease,
  releaseDownloadUrls,
  resolveUpdateMirrorUrl,
  selectReleaseAsset,
  type MessageKey,
  type ReleaseAsset,
  type ReleaseInfo,
  type RuntimePlatform,
} from "@macrohard-todo/core";

export const MOBILE_APP_VERSION = Constants.expoConfig?.version ?? "0.1.0";

export interface MobileUpdateCheckResult {
  currentVersion: string;
  release: ReleaseInfo;
  hasUpdate: boolean;
  recommendedAsset: ReleaseAsset | null;
  downloadUrl: string | null;
}

async function fetchReleaseJson(url: string, signal: AbortSignal): Promise<unknown> {
  const resp = await fetch(url, {
    signal,
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": `DoLaToDo/${MOBILE_APP_VERSION} (${Platform.OS})`,
    },
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function withTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForMobileUpdate(
  mirrorSetting?: string,
): Promise<MobileUpdateCheckResult> {
  const runtime: RuntimePlatform =
    Platform.OS === "ios"
      ? { os: "ios", arch: "arm64", installKind: "ipa" }
      : { os: "android", arch: "arm64", installKind: "apk" };

  const sources = [
    () =>
      withTimeout(12_000, async (signal) => {
        const mirror = resolveUpdateMirrorUrl(mirrorSetting);
        // 优先走加速源（国内无需等待直连超时），失败时再回退直连 GitHub API
        const raw = mirror
          ? await fetchReleaseJson(applyUpdateMirror(GITHUB_LATEST_RELEASE_API, mirror), signal)
              .catch(() => fetchReleaseJson(GITHUB_LATEST_RELEASE_API, signal))
          : await fetchReleaseJson(GITHUB_LATEST_RELEASE_API, signal);
        const release = parseGitHubRelease(raw);
        if (!release) throw new Error("Invalid release payload");
        return release;
      }),
  ];
  const giteeApi = giteeLatestReleaseApi();
  if (giteeApi && isGiteeUpdateEnabled(mirrorSetting)) {
    sources.unshift(() =>
      withTimeout(12_000, async (signal) => {
        const release = parseGiteeRelease(await fetchReleaseJson(giteeApi, signal), runtime);
        if (!release) throw new Error("Gitee release is not ready");
        return release;
      }),
    );
  }
  const release = await findLatestRelease(sources, MOBILE_APP_VERSION);
  const { recommended } = selectReleaseAsset(release.assets, runtime);
  const hasUpdate = isUpdateAvailable(MOBILE_APP_VERSION, release.version);
  return {
    currentVersion: MOBILE_APP_VERSION,
    release,
    hasUpdate,
    recommendedAsset: recommended,
    // 安装包交给系统浏览器下载，中途不能换源，所以先选出最快连通的地址
    downloadUrl:
      hasUpdate && recommended
        ? await fastestUrl(
            releaseDownloadUrls(release.tagName, recommended.name, mirrorSetting),
            (url) =>
              withTimeout(8_000, async (signal) => {
                const resp = await fetch(url, { method: "HEAD", signal });
                // 登录页、验证页也是 200，不能当成安装包
                const isPage = resp.headers.get("content-type")?.startsWith("text/html");
                if (!resp.ok || isPage) throw new Error(`HTTP ${resp.status}`);
              }),
          )
        : null,
  };
}

export function showMobileUpdateAlert(
  info: MobileUpdateCheckResult,
  opts: {
    t: (key: MessageKey, params?: Record<string, string | number>) => string;
    onSkip: (version: string) => void;
  },
) {
  const { t, onSkip } = opts;
  const rawNotes = extractReleaseNotes(info.release.body);
  const summary = rawNotes
    ? rawNotes.length > 420
      ? `${rawNotes.slice(0, 420)}…`
      : rawNotes
    : t("updater.noNotes");
  const message = `${t("updater.currentToLatest", {
    current: info.currentVersion,
    latest: info.release.version,
  })}\n\n${summary}`;

  const primaryUrl = info.downloadUrl ?? info.release.htmlUrl;
  const primaryLabel = info.downloadUrl
    ? Platform.OS === "ios"
      ? t("updater.mobileDownloadIpa")
      : t("updater.mobileDownloadApk")
    : t("updater.openRelease");

  Alert.alert(
    t("updater.availableTitle", { version: info.release.version }),
    message,
    [
      {
        text: t("updater.skipVersion"),
        style: "destructive",
        onPress: () => onSkip(info.release.version),
      },
      {
        text: t("updater.later"),
        style: "cancel",
      },
      {
        text: primaryLabel,
        onPress: () => {
          void Linking.openURL(primaryUrl).catch(() => {});
        },
      },
    ],
  );
}
