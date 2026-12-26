import { AppState } from "react-native";
import { requireOptionalNativeModule } from "expo";
import { fetch } from "expo/fetch";
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import { create } from "zustand";
import { downloadFromFastest } from "@dolatodo/core";

const PROBE_BYTES = 256 * 1024;
const PROBE_TIMEOUT_MS = 15_000;
const STALL_TIMEOUT_MS = 30_000;

/** 只有 Android 有这个模块，代码在 modules/app-update */
const appUpdate = requireOptionalNativeModule<{ install(fileUri: string): Promise<void> }>(
  "AppUpdate",
);

interface ApkDownload {
  version: string;
  written: number;
  /** 服务器没有给出大小时不大于 0 */
  total: number;
}

export const useApkDownload = create<{ current: ApkDownload | null }>(() => ({ current: null }));

let controller: AbortController | null = null;

export const canInstallApk = appUpdate !== null;

export function cancelApkDownload(): void {
  controller?.abort();
}

const updatesDir = () => new Directory(Paths.cache, "updates");

/** 安装完成后删掉安装包，不占用手机空间 */
export function clearDownloadedApk(): void {
  const dir = updatesDir();
  if (dir.exists && !controller) dir.delete();
}

/** 实际下载一小段来比较速度：能连上 GitHub 不等于下载得动 */
async function probeSpeed(url: string): Promise<void> {
  const probe = new AbortController();
  const timer = setTimeout(() => probe.abort(), PROBE_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: probe.signal });
    // 登录页、验证页也是 200，不能当成安装包
    if (!resp.ok || !resp.body || resp.headers.get("content-type")?.startsWith("text/html")) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const reader = resp.body.getReader();
    for (let received = 0; received < PROBE_BYTES; ) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
    }
  } finally {
    clearTimeout(timer);
    probe.abort();
  }
}

/** 下载到 target；长时间没有进展时放弃，由调用方换下一个地址 */
async function downloadTo(
  url: string,
  target: File,
  signal: AbortSignal,
  onProgress: (written: number, total: number) => void,
): Promise<void> {
  if (target.exists) target.delete();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => task.cancel(), STALL_TIMEOUT_MS);
  };
  const task = new DownloadTask(url, target, {
    signal,
    onProgress: ({ bytesWritten, totalBytes }) => {
      watch();
      onProgress(bytesWritten, totalBytes);
    },
  });
  watch();
  try {
    if (!(await task.downloadAsync())) throw new Error("Download interrupted");
  } finally {
    clearTimeout(timer);
  }
}

/** 系统不允许后台的软件弹出界面，所以等用户回来再打开安装 */
function waitUntilActive(): Promise<void> {
  if (AppState.currentState === "active") return Promise.resolve();
  return new Promise((resolve) => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      sub.remove();
      resolve();
    });
  });
}

/** 下载安装包并打开系统安装界面。用户取消时返回 false，失败时抛错 */
export async function downloadAndInstallApk(
  version: string,
  urls: readonly string[],
): Promise<boolean> {
  if (!appUpdate) throw new Error("In-app update is unavailable");
  if (controller) return false;
  const running = new AbortController();
  controller = running;
  const report = (written: number, total: number) =>
    useApkDownload.setState({ current: { version, written, total } });
  report(0, 0);
  try {
    const dir = updatesDir();
    const apk = new File(dir, `DoLaToDo_${version}.apk`);
    // 上次下载好但没有安装时直接使用
    if (!apk.exists) {
      if (dir.exists) dir.delete();
      dir.create({ intermediates: true });
      const part = new File(dir, "download.part");
      await downloadFromFastest(
        urls,
        probeSpeed,
        (url) => downloadTo(url, part, running.signal, report),
        running.signal,
      );
      part.rename(apk.name);
    }
    await waitUntilActive();
    if (running.signal.aborted) return false;
    try {
      await appUpdate.install(apk.uri);
    } catch (err) {
      if (apk.exists) apk.delete();
      throw err;
    }
    return true;
  } catch (err) {
    if (running.signal.aborted) return false;
    throw err;
  } finally {
    controller = null;
    useApkDownload.setState({ current: null });
  }
}
