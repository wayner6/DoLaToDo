import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelApkDownload,
  clearDownloadedApk,
  downloadAndInstallApk,
  useApkDownload,
} from "../src/utils/apkUpdate";
import { control, disk, downloaded, installed, network, reset } from "./stubs/expo-update";
import { AppState } from "./stubs/native";

const APK = "file:///cache/updates/DoLaToDo_1.0.0.apk";
const run = () => downloadAndInstallApk("1.0.0", ["gitee", "github", "mirror"]);

beforeEach(() => {
  reset();
  control.probeOrder = ["gitee", "github", "mirror"];
  AppState.currentState = "active";
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("in-app Android update", () => {
  it("downloads from the source that delivers data first, then opens the installer", async () => {
    control.probeOrder = ["mirror", "gitee", "github"];
    const done = run();
    await vi.advanceTimersByTimeAsync(100);
    expect(await done).toBe(true);
    expect(downloaded).toEqual(["mirror"]);
    expect(installed).toEqual([`${APK}=apk from mirror`]);
    expect(useApkDownload.getState().current).toBeNull();
  });

  it("skips web pages and moves on when a download breaks or stops making progress", async () => {
    network.set("gitee", "page");
    network.set("github", "stalled");
    const done = run();
    await vi.advanceTimersByTimeAsync(29_000);
    expect(downloaded).toEqual(["github"]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(await done).toBe(true);
    expect(downloaded).toEqual(["github", "mirror"]);
    expect(installed).toEqual([`${APK}=apk from mirror`]);
  });

  it("reports the failure when every source breaks, leaving nothing to install", async () => {
    for (const url of control.probeOrder) network.set(url, "broken");
    const done = expect(run()).rejects.toThrow("connection reset");
    await vi.advanceTimersByTimeAsync(200);
    await done;
    expect(downloaded).toHaveLength(3);
    expect(disk.has(APK)).toBe(false);
  });

  it("stops at once when the user cancels", async () => {
    network.set("gitee", "stalled");
    const done = run();
    await vi.advanceTimersByTimeAsync(100);
    expect(useApkDownload.getState().current).toMatchObject({ written: 1, total: 2 });
    cancelApkDownload();
    expect(await done).toBe(false);
    expect(downloaded).toEqual(["gitee"]);
    expect(installed).toEqual([]);
  });

  it("waits for the user to come back before opening the installer", async () => {
    AppState.currentState = "background";
    const done = run();
    await vi.advanceTimersByTimeAsync(100);
    expect(installed).toEqual([]);
    for (const fn of [...AppState.listeners]) fn("active");
    expect(await done).toBe(true);
    expect(installed).toHaveLength(1);
  });

  it("reuses a finished download, and removes it when invalid or no longer needed", async () => {
    const first = run();
    await vi.advanceTimersByTimeAsync(100);
    await first;
    expect(await run()).toBe(true);
    expect(downloaded).toHaveLength(1);

    control.installError = new Error("not a valid package");
    await expect(run()).rejects.toThrow("not a valid package");
    expect(disk.has(APK)).toBe(false);

    disk.set(APK, "apk");
    clearDownloadedApk();
    expect(disk.size).toBe(0);
  });
});
