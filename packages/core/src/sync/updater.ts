import type { Settings } from "../domain/model";
import giteeRepo from "./giteeRepo.json";

export const GITHUB_REPO_OWNER = "wayner6";
export const GITHUB_REPO_NAME = "DoLaToDo";
export const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`;
export const GITHUB_RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases`;
export const AUTO_UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_UPDATE_MIRROR_URL = "https://update.wayner6.top/";

/** Gitee 上只放安装包的仓库，供访问 GitHub 困难的用户下载；giteeRepo.json 留空表示未启用 */
const GITEE_REPO_PATH =
  giteeRepo.owner && giteeRepo.repo ? `${giteeRepo.owner}/${giteeRepo.repo}` : "";

export function giteeLatestReleaseApi(repoPath = GITEE_REPO_PATH): string | undefined {
  return repoPath
    ? `https://gitee.com/api/v5/repos/${repoPath}/releases/latest`
    : undefined;
}

/** 用户没有指定加速源时才自动使用 Gitee */
export function isGiteeUpdateEnabled(setting?: string, repoPath = GITEE_REPO_PATH): boolean {
  return Boolean(repoPath) && !(setting ?? "").trim();
}

/** 解析实际生效的镜像前缀：默认及留空均使用内置加速源，仅 `"direct"` 表示强制直连 */
export function resolveUpdateMirrorUrl(setting?: string): string | undefined {
  const trimmed = (setting ?? "").trim();
  if (!trimmed) return DEFAULT_UPDATE_MIRROR_URL;
  if (trimmed === "direct") return undefined;
  return trimmed;
}

/** 将 GitHub 地址套上用户配置的 HTTPS 加速前缀（空值或非 https 则原样直连） */
export function applyUpdateMirror(url: string, mirrorBase?: string): string {
  const base = (mirrorBase ?? "").trim();
  if (!base || base === "direct" || !base.startsWith("https://")) return url;
  const normalized = base.endsWith("/") ? base : `${base}/`;
  return `${normalized}${url}`;
}

export interface ReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
}

export interface ReleaseInfo {
  version: string;
  tagName: string;
  name: string;
  htmlUrl: string;
  publishedAt?: string;
  body: string;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export type RuntimeOs = "windows" | "macos" | "linux" | "android" | "ios";
export type RuntimeArch = "x64" | "arm64";
export type RuntimeInstallKind =
  | "installer"
  | "portable"
  | "dmg"
  | "appimage"
  | "deb"
  | "apk"
  | "ipa";

export interface RuntimePlatform {
  os: RuntimeOs;
  arch: RuntimeArch;
  installKind: RuntimeInstallKind;
}

export interface SelectedReleaseAssets {
  recommended: ReleaseAsset | null;
  checksums: ReleaseAsset | null;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw).split("+")[0] ?? "";
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

/**
 * 比较两个 SemVer 2.0.0 版本号（兼容 `v` 前缀与 prerelease）。
 * 返回值：`> 0` 表示 a > b，`0` 表示相等，`< 0` 表示 a < b。
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;

    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) return Number(ai) - Number(bi);
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

export function isUpdateAvailable(
  currentVersion: string,
  latestVersion: string,
): boolean {
  return compareSemver(latestVersion, currentVersion) > 0;
}

export function parseGitHubRelease(raw: unknown): ReleaseInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const tagName = typeof obj.tag_name === "string" ? obj.tag_name.trim() : "";
  if (!tagName) return null;
  const version = normalizeVersion(tagName);
  if (!parseSemver(version)) return null;

  const htmlUrl =
    typeof obj.html_url === "string" && obj.html_url.startsWith("https://")
      ? obj.html_url
      : `${GITHUB_RELEASES_PAGE_URL}/tag/${tagName}`;

  const rawAssets = Array.isArray(obj.assets) ? obj.assets : [];
  const assets: ReleaseAsset[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== "object") continue;
    const a = item as Record<string, unknown>;
    const name = typeof a.name === "string" ? a.name.trim() : "";
    const downloadUrl =
      typeof a.browser_download_url === "string"
        ? a.browser_download_url.trim()
        : "";
    const size =
      typeof a.size === "number" && Number.isFinite(a.size) && a.size >= 0
        ? a.size
        : 0;
    if (name && downloadUrl.startsWith("https://")) {
      assets.push({ name, downloadUrl, size });
    }
  }

  return {
    version,
    tagName,
    name:
      typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : tagName,
    htmlUrl,
    publishedAt:
      typeof obj.published_at === "string" ? obj.published_at : undefined,
    body: typeof obj.body === "string" ? obj.body : "",
    prerelease: Boolean(obj.prerelease),
    assets,
  };
}

/** Gitee 接口与 GitHub 相近。校验文件最后上传，没有它说明还没传完，不能使用 */
export function parseGiteeRelease(
  raw: unknown,
  platform: RuntimePlatform,
  repoPath = GITEE_REPO_PATH,
): ReleaseInfo | null {
  const release = parseGitHubRelease(raw);
  if (!release || release.prerelease) return null;
  const { recommended, checksums } = selectReleaseAsset(release.assets, platform);
  if (!recommended || !checksums) return null;
  return {
    ...release,
    htmlUrl: `https://gitee.com/${repoPath}/releases/tag/${release.tagName}`,
  };
}

/** 同一个发布文件的全部下载地址；内容是否一致由校验文件保证 */
export function releaseDownloadUrls(
  tagName: string,
  fileName: string,
  setting?: string,
  repoPath = GITEE_REPO_PATH,
): string[] {
  const suffix = `releases/download/${encodeURIComponent(tagName)}/${encodeURIComponent(fileName)}`;
  const github = `https://github.com/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/${suffix}`;
  const urls = [github, applyUpdateMirror(github, resolveUpdateMirrorUrl(setting))];
  if (isGiteeUpdateEnabled(setting, repoPath)) {
    urls.unshift(`https://gitee.com/${repoPath}/${suffix}`);
  }
  return [...new Set(urls)];
}

/** 并发执行，最先被接受的结果立即返回；都不被接受时等全部结束 */
function firstAccepted<T>(
  tasks: readonly (() => Promise<T>)[],
  accept: (value: T) => boolean,
): Promise<{ hit?: T; values: T[]; errors: unknown[] }> {
  return new Promise((resolve) => {
    const values: T[] = [];
    const errors: unknown[] = [];
    let left = tasks.length;
    if (left === 0) resolve({ values, errors });
    for (const [index, task] of tasks.entries()) {
      task()
        .then((value) => {
          if (accept(value)) resolve({ hit: value, values, errors });
          else values.push(value);
        })
        .catch((err: unknown) => {
          errors[index] = err;
        })
        .finally(() => {
          left -= 1;
          if (left === 0) resolve({ values, errors });
        });
    }
  });
}

/**
 * 同时查询各发布源：任何一个有新版本就立即采用，不等较慢的源；
 * 都没有时取其中最新的，避免某个源落后造成误判。全部失败时抛出最后一个源的错误。
 */
export async function findLatestRelease(
  sources: readonly (() => Promise<ReleaseInfo>)[],
  currentVersion: string,
): Promise<ReleaseInfo> {
  const { hit, values, errors } = await firstAccepted(sources, (r) =>
    isUpdateAvailable(currentVersion, r.version),
  );
  if (hit) return hit;
  if (values.length === 0) throw errors[sources.length - 1];
  return values.reduce((a, b) => (compareSemver(b.version, a.version) > 0 ? b : a));
}

/** 返回最先连通的地址；都连不上时退回最后一个 */
export async function fastestUrl(
  urls: readonly string[],
  probe: (url: string) => Promise<void>,
): Promise<string> {
  const { hit } = await firstAccepted(
    urls.map((url) => () => probe(url).then(() => url)),
    () => true,
  );
  return hit ?? urls[urls.length - 1];
}

/** 从最快的地址下载；中途失败就换剩下的地址重来，全部失败时抛出最后一个错误 */
export async function downloadFromFastest<T>(
  urls: readonly string[],
  probe: (url: string) => Promise<void>,
  download: (url: string) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const remaining = [...urls];
  let lastError: unknown = new Error("No download source");
  while (remaining.length > 0) {
    const url = remaining.length > 1 ? await fastestUrl(remaining, probe) : remaining[0];
    if (signal?.aborted) throw new Error("Download cancelled");
    try {
      return await download(url);
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      remaining.splice(remaining.indexOf(url), 1);
    }
  }
  throw lastError;
}

export function selectReleaseAsset(
  assets: readonly ReleaseAsset[],
  platform: RuntimePlatform,
): SelectedReleaseAssets {
  const checksums =
    assets.find((a) => a.name.toLowerCase() === "sha256sums.txt") ?? null;

  const findBy = (pred: (lower: string) => boolean): ReleaseAsset | null =>
    assets.find((a) => pred(a.name.toLowerCase())) ?? null;

  let recommended: ReleaseAsset | null = null;
  switch (platform.os) {
    case "windows":
      if (platform.installKind === "portable") {
        recommended =
          findBy((n) => n.endsWith("_portable.zip")) ??
          findBy((n) => n.endsWith("-setup.exe"));
      } else {
        recommended =
          findBy((n) => n.endsWith("-setup.exe")) ??
          findBy((n) => n.endsWith("_portable.zip"));
      }
      break;
    case "macos":
      recommended =
        platform.arch === "arm64"
          ? findBy((n) => n.endsWith("_aarch64.dmg")) ??
            findBy((n) => n.endsWith(".dmg"))
          : findBy((n) => n.endsWith("_x64.dmg")) ??
            findBy((n) => n.endsWith(".dmg"));
      break;
    case "linux":
      recommended =
        platform.installKind === "appimage"
          ? findBy((n) => n.endsWith(".appimage")) ??
            findBy((n) => n.endsWith(".deb"))
          : findBy((n) => n.endsWith(".deb")) ??
            findBy((n) => n.endsWith(".appimage"));
      break;
    case "android":
      recommended = findBy((n) => n.endsWith(".apk"));
      break;
    case "ios":
      recommended = findBy((n) => n.endsWith(".ipa"));
      break;
  }

  return { recommended, checksums };
}

/** 解析 `sha256sum` 生成的 `SHA256SUMS.txt` 文本（`<64-hex>  <filename>`） */
export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const filename = match[2].trim();
    if (filename) {
      map.set(filename, hash);
    }
  }
  return map;
}

/** 从 GitHub Release body 提取「本次更新」段落（剔除冗长的安装包说明与安全提示） */
export function extractReleaseNotes(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  const stopIdx = trimmed.search(/\n##\s*(安装包说明|Downloads|Install)/i);
  const sliced = stopIdx >= 0 ? trimmed.slice(0, stopIdx).trim() : trimmed;
  return sliced.replace(/^##\s*本次更新\s*\r?\n+/, "").trim();
}

export function shouldAutoCheckUpdate(
  settings: Pick<Settings, "autoCheckUpdates" | "lastUpdateCheckAt">,
  now: number = Date.now(),
): boolean {
  if (settings.autoCheckUpdates === false) return false;
  const last = settings.lastUpdateCheckAt;
  if (typeof last === "number" && Number.isFinite(last)) {
    return now - last >= AUTO_UPDATE_CHECK_INTERVAL_MS;
  }
  return true;
}

export function isVersionSkipped(
  settings: Pick<Settings, "skippedUpdateVersion">,
  version: string,
): boolean {
  if (!settings.skippedUpdateVersion) return false;
  return (
    normalizeVersion(settings.skippedUpdateVersion) === normalizeVersion(version)
  );
}

export function formatAssetSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}
