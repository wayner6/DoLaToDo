import { Alert, Linking, Platform } from "react-native";
import Constants from "expo-constants";
import {
  GITHUB_LATEST_RELEASE_API,
  applyUpdateMirror,
  createLogger,
  extractReleaseNotes,
  fastestUrl,
  findLatestRelease,
  formatLogError,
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
} from "@dolatodo/core";
import { canInstallApk, clearDownloadedApk, downloadAndInstallApk } from "./apkUpdate";

const log = createLogger("mobile.updater");

export const MOBILE_APP_VERSION = Constants.expoConfig?.version ?? "0.1.0";

export interface MobileUpdateCheckResult {
  currentVersion: string;
  release: ReleaseInfo;
  hasUpdate: boolean;
  recommendedAsset: ReleaseAsset | null;
  /** 安装包的全部下载地址；没有合适的安装包时为空 */
  downloadUrls: string[];
  /** 交给系统浏览器打开的地址；Android 在软件内下载，不需要 */
  browserUrl: string | null;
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

/** 浏览器下载中途不能换源，所以先选出最快连通的地址 */
function pickBrowserUrl(urls: readonly string[]): Promise<string> {
  return fastestUrl(urls, (url) =>
    withTimeout(8_000, async (signal) => {
      const resp = await fetch(url, { method: "HEAD", signal });
      // 登录页、验证页也是 200，不能当成安装包
      const isPage = resp.headers.get("content-type")?.startsWith("text/html");
      if (!resp.ok || isPage) throw new Error(`HTTP ${resp.status}`);
    }),
  );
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
  if (!hasUpdate) {
    try {
      clearDownloadedApk();
    } catch (err) {
      log.warn("Failed to remove the installed package", { error: formatLogError(err) });
    }
  }
  const downloadUrls =
    hasUpdate && recommended
      ? releaseDownloadUrls(release.tagName, recommended.name, mirrorSetting)
      : [];
  return {
    currentVersion: MOBILE_APP_VERSION,
    release,
    hasUpdate,
    recommendedAsset: recommended,
    downloadUrls,
    browserUrl:
      downloadUrls.length > 0 && !canInstallApk ? await pickBrowserUrl(downloadUrls) : null,
  };
}

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

function openInBrowser(url: string): void {
  Linking.openURL(url).catch((err: unknown) => {
    log.warn("Failed to open the browser", { error: formatLogError(err) });
  });
}

async function installInApp(info: MobileUpdateCheckResult, t: Translate): Promise<void> {
  try {
    await downloadAndInstallApk(info.release.version, info.downloadUrls);
  } catch (err) {
    log.warn("In-app update failed", { error: formatLogError(err) });
    Alert.alert(
      t("updater.availableTitle", { version: info.release.version }),
      t("updater.downloadFailed", { err: err instanceof Error ? err.message : String(err) }),
      [
        { text: t("updater.later"), style: "cancel" },
        {
          text: t("updater.openInBrowser"),
          onPress: () => void pickBrowserUrl(info.downloadUrls).then(openInBrowser),
        },
      ],
    );
  }
}

export function showMobileUpdateAlert(
  info: MobileUpdateCheckResult,
  opts: {
    t: Translate;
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

  const inApp = canInstallApk && info.downloadUrls.length > 0;
  const primaryLabel = inApp
    ? t("updater.downloadAndInstall")
    : info.browserUrl
      ? Platform.OS === "ios"
        ? t("updater.mobileDownloadIpa")
        : t("updater.openInBrowser")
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
          if (inApp) void installInApp(info, t);
          else openInBrowser(info.browserUrl ?? info.release.htmlUrl);
        },
      },
    ],
  );
}
