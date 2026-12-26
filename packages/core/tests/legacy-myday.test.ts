import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  doSyncWith,
  fingerprint,
  mergeDB,
  normalizeDb,
  resolveStartupView,
  type DB,
  type SyncTransport,
} from "../src";

/** 0.8.x 及更早版本写出的数据：任务带 myDay，设置里有已取消的选项 */
function legacyDb(): DB {
  const db = createDB("dev_old");
  const task = createTask("dev_old", { listId: DEFAULT_LIST_ID, title: "买牛奶" });
  return {
    ...db,
    tasks: [
      { ...task, myDay: "2026-12-20" } as typeof task,
      { ...task, id: "task_null", myDay: null } as typeof task,
    ],
    settings: {
      ...db.settings,
      appBadgeMode: "myday",
      startupView: "last",
      lastViewKey: "smart:myday",
      smartListVisibility: { tomorrow: true },
      myDayRollover: "auto",
      desktopWidget: { ...db.settings.desktopWidget, viewKey: "smart:myday" },
    } as unknown as DB["settings"],
  };
}

describe("data written by versions that still had My Day", () => {
  it("keeps every todo, drops the marker and falls back to the to-do page", () => {
    const old = legacyDb();
    const db = normalizeDb(old);
    expect(db.tasks.map((t) => t.title)).toEqual(["买牛奶", "买牛奶"]);
    expect(db.tasks.some((t) => "myDay" in t)).toBe(false);
    expect(db.tasks.map((t) => t.updatedAt)).toEqual(old.tasks.map((t) => t.updatedAt));
    expect(db.settings.appBadgeMode).toBe("all");
    expect(db.settings.desktopWidget?.viewKey).toBe("smart:all");
    expect(resolveStartupView(db)).toEqual({ type: "smart", id: "all" });
  });

  it("does not upload just because the remote still has the marker", async () => {
    const remote = legacyDb();
    const webdavUpload = vi.fn(async () => ({ status: 201, precondition: false }));
    const transport = {
      webdavDownload: vi.fn(async () => ({ body: JSON.stringify(remote), etag: '"1"' })),
      webdavUpload,
      webdavMkcol: vi.fn(async () => ({ status: 201 })),
      webdavUploadBinary: vi.fn(async () => ({ status: 200 })),
      webdavDownloadBinary: vi.fn(async () => null),
    } as unknown as SyncTransport;
    const cfg = { url: "https://dav.example.com", user: "u", password: "p", encrypt: false };
    const result = await doSyncWith(normalizeDb(remote), cfg, transport);
    expect(result.db.tasks).toHaveLength(2);
    expect(result.db.tasks.some((t) => "myDay" in t)).toBe(false);
    expect(webdavUpload).not.toHaveBeenCalled();
  });

  it("treats a copy with and without the marker as the same content", () => {
    const old = legacyDb();
    const current = normalizeDb(old);
    expect(fingerprint(current)).toBe(fingerprint(old));
    expect(fingerprint(mergeDB(old, current).db)).toBe(fingerprint(mergeDB(current, old).db));

    const edited: DB = { ...current, tasks: current.tasks.map((t) => ({ ...t, title: "x" })) };
    expect(fingerprint(edited)).not.toBe(fingerprint(old));
  });
});
