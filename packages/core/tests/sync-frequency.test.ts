import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_SYNC_DEBOUNCE_MS,
  AUTO_SYNC_MAX_WAIT_MS,
  DEFAULT_LIST_ID,
  createTodoStore,
  setActiveLocale,
  syncStatusView,
  type PlatformAdapter,
} from "@macrohard-todo/core";

const URL_BASE = "https://dav.example.com/x/";

function makeServer() {
  return {
    body: null as string | null,
    version: 0,
    folders: true,
    fail: null as string | null,
    hang: false,
    calls: [] as string[],
    count(kind: string) {
      return this.calls.filter((c) => c === kind).length;
    },
  };
}

async function makeStore(server: ReturnType<typeof makeServer>) {
  const kv = new Map<string, string>();
  const adapter = {
    loadDb: async () => ({ db: null, path: "x", status: "not_found" }),
    saveDb: async () => {},
    kvGet: async (k: string) => kv.get(k) ?? null,
    kvSet: async (k: string, v: string) => void kv.set(k, v),
    secretGet: async () => "p",
    attachmentExists: async () => false,
    webdavMkcol: async () => {
      server.calls.push("MKCOL");
      server.folders = true;
      return { status: 201 };
    },
    webdavDownload: async (_u: string, _n: string, _p: string, tag?: string | null) => {
      server.calls.push("GET");
      if (server.hang) await new Promise(() => {});
      if (server.fail) throw server.fail;
      if (server.body === null) return null;
      const etag = `"v${server.version}"`;
      if (tag === etag) {
        server.calls.push("304");
        return { body: "", etag, notModified: true };
      }
      return { body: server.body, etag };
    },
    webdavUpload: async (_u: string, _n: string, _p: string, body: string) => {
      server.calls.push("PUT");
      if (server.fail) throw server.fail;
      if (!server.folders) throw "目标目录不存在 (HTTP 409)";
      server.body = body;
      server.version += 1;
      return { status: 204, precondition: false, etag: `"v${server.version}"` };
    },
  } as unknown as PlatformAdapter;
  const store = createTodoStore(adapter);
  await store.getState().init();
  store.getState().updateSettings({ webdavUrl: URL_BASE, webdavUser: "u" });
  return store;
}

describe("3.5 sync frequency", () => {
  let server: ReturnType<typeof makeServer>;
  let store: Awaited<ReturnType<typeof makeStore>>;
  const add = (title: string) =>
    store.getState().addTask({ listId: DEFAULT_LIST_ID, title });
  const status = () => {
    const s = store.getState();
    return syncStatusView({ sync: s.sync, syncPending: s.syncPending, settings: s.db.settings })?.key;
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    setActiveLocale("en");
    server = makeServer();
    store = await makeStore(server);
  });
  afterEach(() => vi.useRealTimers());

  it("creates folders only when the remote is missing or rejects the upload", async () => {
    await store.getState().syncNow();
    expect(server.count("MKCOL")).toBeGreaterThan(0);
    server.calls = [];
    add("one");
    await store.getState().syncNow();
    expect(server.calls).toEqual(["GET", "PUT"]);

    server.folders = false;
    server.calls = [];
    add("two");
    await store.getState().syncNow();
    expect(store.getState().sync.error).toBeNull();
    expect(server.calls.filter((c) => c === "PUT")).toHaveLength(2);
    expect(server.body).toContain("two");
  });

  it("does not download an unchanged remote, but still picks up remote and local changes", async () => {
    await store.getState().syncNow();
    server.calls = [];
    await store.getState().syncNow();
    expect(server.calls).toEqual(["GET", "304"]);

    const remote = JSON.parse(server.body!);
    remote.tasks.push({
      id: "r1", listId: DEFAULT_LIST_ID, title: "remote", steps: [], attachments: [],
      completed: false, order: 1, createdAt: Date.now(), updatedAt: Date.now(), updatedBy: "other",
    });
    server.body = JSON.stringify(remote);
    server.version += 1;
    await store.getState().syncNow();
    expect(store.getState().db.tasks.map((t) => t.title)).toEqual(["remote"]);

    server.calls = [];
    add("local");
    await store.getState().syncNow();
    expect(server.calls).toEqual(["GET", "PUT"]);
  });

  it("waits for a pause in editing, but not longer than the maximum", async () => {
    await store.getState().syncNow();
    server.calls = [];
    add("a");
    expect(status()).toBe("sync.statusPending");
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_DEBOUNCE_MS - 1);
    expect(server.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.count("PUT")).toBe(1);
    expect(status()).toBe("sync.statusSynced");

    server.calls = [];
    for (let waited = 0; waited < AUTO_SYNC_MAX_WAIT_MS; waited += 2000) {
      expect(server.count("PUT")).toBe(0);
      add(`burst ${waited}`);
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(server.count("PUT")).toBe(1);
  });

  it("backs off while offline and uploads once the network is back", async () => {
    await store.getState().syncNow();
    server.calls = [];
    server.fail = "Download failed: error sending request";
    add("offline edit");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(status()).toBe("sync.statusOfflinePending");
    const attempts = server.count("GET");
    expect(attempts).toBeGreaterThanOrEqual(3);
    expect(attempts).toBeLessThanOrEqual(6);
    for (let i = 0; i < 5; i++) await store.getState().autoSync();
    expect(server.count("GET")).toBe(attempts);

    server.fail = null;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(server.body).toContain("offline edit");
    expect(status()).toBe("sync.statusSynced");
  });

  it("stops automatic retries after 401 until a manual sync succeeds", async () => {
    await store.getState().syncNow();
    server.calls = [];
    server.fail = "Download failed: HTTP 401 Unauthorized";
    add("x");
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    add("y");
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    await store.getState().autoSync();
    await store.getState().flushSync();
    expect(server.count("GET")).toBe(1);
    expect(status()).toBe("sync.statusAuth");

    server.fail = null;
    await store.getState().syncNow();
    expect(server.body).toContain("y");
    expect(store.getState().syncPending).toBe(false);
  });

  it("flushes pending edits at once and gives up after the limit", async () => {
    await store.getState().syncNow();
    server.calls = [];
    await store.getState().flushSync();
    expect(server.calls).toEqual([]);
    add("before quit");
    await store.getState().flushSync();
    expect(server.body).toContain("before quit");

    server.hang = true;
    add("stuck");
    let done = false;
    void store.getState().flushSync(4000).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(3999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });

  it("syncs an edit made while another sync is running", async () => {
    const running = store.getState().syncNow();
    add("during");
    await running;
    expect(store.getState().syncPending).toBe(true);
    await vi.advanceTimersByTimeAsync(AUTO_SYNC_DEBOUNCE_MS);
    expect(server.body).toContain("during");
    expect(store.getState().syncPending).toBe(false);
  });
});
