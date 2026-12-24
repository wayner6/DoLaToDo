import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDB, createTask, doSyncWith, DEFAULT_LIST_ID, type DB } from "@macrohard-todo/core";
import { tauriAdapter } from "../src/adapter/tauriAdapter";

/** 用内存 WebDAV 代替 Rust 端，验证桌面适配器把防覆盖参数真正传了下去 */
const server = vi.hoisted(() => ({
  body: null as string | null,
  version: 0,
  beforeUpload: undefined as (() => void) | undefined,
}));
vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: (p: string) => p,
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    const etag = () => `"${server.version}"`;
    if (cmd === "webdav_download") {
      if (server.body === null) return null;
      if (args.ifNoneMatch === etag()) return { body: "", etag: etag(), notModified: true };
      return { body: server.body, etag: etag() };
    }
    if (cmd === "webdav_upload") {
      const race = server.beforeUpload;
      server.beforeUpload = undefined;
      race?.();
      const stale = args.ifMatch ? args.ifMatch !== etag() : false;
      if (stale || (args.ifNoneMatch && server.body !== null)) {
        return { status: 412, precondition: true };
      }
      server.body = String(args.body);
      server.version += 1;
      return { status: 201, precondition: false, etag: etag() };
    }
    return { status: 201 };
  },
}));

const cfg = { url: "https://dav.test/x", user: "u", password: "p", encrypt: false };
const device = (id: string, title: string): DB => {
  const db = createDB(id);
  db.tasks.push({ ...createTask(id, { listId: DEFAULT_LIST_ID, title, order: 0 }), id });
  return db;
};
const titles = (db: DB) => db.tasks.map((t) => t.title).sort();
const sync = (db: DB) => doSyncWith(db, cfg, tauriAdapter);

describe("two desktops on one WebDAV folder", () => {
  beforeEach(() => {
    server.body = null;
    server.version = 0;
    server.beforeUpload = undefined;
  });

  it("merges instead of overwriting when both create the remote file at once", async () => {
    server.beforeUpload = () => {
      server.body = JSON.stringify(device("b", "from B"));
      server.version = 7;
    };
    const a = await sync(device("a", "from A"));
    expect(titles(a.db)).toEqual(["from A", "from B"]);
    expect(titles(JSON.parse(server.body!) as DB)).toEqual(["from A", "from B"]);
  });

  it("merges when the remote file changes between download and upload", async () => {
    await sync(device("a", "from A"));
    server.beforeUpload = () => {
      const other = JSON.parse(server.body!) as DB;
      other.tasks.push(device("c", "from C").tasks[0]);
      server.body = JSON.stringify(other);
      server.version += 1;
    };
    await sync(device("b", "from B"));
    expect(titles(JSON.parse(server.body!) as DB)).toEqual(["from A", "from B", "from C"]);
  });
});
