import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTodoStore,
  DEFAULT_LIST_ID,
  doSyncWith,
  fingerprint,
  prepareBackupRestore,
  TRASH_RETENTION_MS,
  type DB,
  type PlatformAdapter,
  type SyncConfig,
  type SyncTransport,
  type WebdavDownloadResult,
  type WebdavUploadResult,
} from "../src";

/** Deterministic PRNG (mulberry32) so fuzz runs are 100% reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class MemoryWebdavServer {
  body: string | null = null;
  etag: string | null = null;
  version = 0;
  readonly weakEtags: boolean;

  constructor(opts?: { weakEtags?: boolean }) {
    this.weakEtags = opts?.weakEtags ?? false;
  }

  private nextEtag(): string {
    this.version += 1;
    return this.weakEtags ? `W/"v${this.version}"` : `"v${this.version}"`;
  }

  transport(): SyncTransport {
    return {
      webdavTest: async () => ({ status: 200 }),
      webdavDownload: async (): Promise<WebdavDownloadResult | null> => {
        if (this.body === null) {
          return null;
        }
        return { body: this.body, etag: this.etag };
      },
      webdavUpload: async (
        _url,
        _user,
        _pass,
        body,
        expectedEtag,
        ifNoneMatch,
      ): Promise<WebdavUploadResult> => {
        if (ifNoneMatch) {
          if (this.body !== null) {
            return { status: 412, precondition: true, etag: null };
          }
        } else if (expectedEtag) {
          if (this.body === null || this.etag !== expectedEtag) {
            return { status: 412, precondition: true, etag: null };
          }
        }
        this.body = body;
        this.etag = this.nextEtag();
        return { status: 204, precondition: false, etag: this.etag };
      },
      webdavMkcol: async () => ({ status: 201 }),
      webdavUploadBinary: async () => ({ status: 201 }),
      webdavDownloadBinary: async () => "",
      cryptoEncrypt: async (_p, plain) => plain,
      cryptoDecrypt: async (_p, payload) => payload,
    };
  }
}

function makeDevice(deviceId: string, server: MemoryWebdavServer) {
  let savedDb: DB | null = null;
  const kv = new Map<string, string>();
  const secrets = new Map<string, string>([["webdav_password", "pass"]]);
  const transport = server.transport();

  const adapter: PlatformAdapter = {
    loadDb: async () => ({
      db: savedDb ? structuredClone(savedDb) : null,
      path: `${deviceId}.json`,
      warning: null,
      status: savedDb ? "ok" : "not_found",
    }),
    saveDb: async (db) => {
      savedDb = structuredClone(db);
    },
    exportData: async () => {},
    importData: async () => "",
    attachmentAdd: async () => {
      throw new Error("unused");
    },
    attachmentRead: async () => "",
    attachmentSave: async () => {},
    attachmentExists: async () => false,
    attachmentDelete: async () => {},
    attachmentReveal: async () => {},
    secretSet: async (k, v) => {
      secrets.set(k, v);
    },
    secretGet: async (k) => secrets.get(k) ?? null,
    secretDelete: async (k) => {
      secrets.delete(k);
    },
    kvGet: async (k) => kv.get(k) ?? null,
    kvSet: async (k, v) => {
      kv.set(k, v);
    },
    ...transport,
  };

  const store = createTodoStore(adapter);
  return { store, transport, adapter };
}

function canonicalFingerprint(db: DB) {
  return {
    tasks: [...db.tasks]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((t) => ({
        id: t.id,
        title: t.title,
        listId: t.listId,
        completed: t.completed,
        importance: t.importance,
        order: t.order,
        steps: (t.steps ?? []).map((s) => `${s.id}:${s.order}:${s.completed}`),
        deletedAt: t.deletedAt ?? null,
      })),
    lists: [...db.lists]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((l) => ({
        id: l.id,
        name: l.name,
        groupId: l.groupId ?? null,
        order: l.order,
        deletedAt: l.deletedAt ?? null,
      })),
    groups: [...db.groups]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((g) => ({
        id: g.id,
        name: g.name,
        order: g.order,
        deletedAt: g.deletedAt ?? null,
      })),
  };
}

describe("Dual-device + in-memory WebDAV sync fuzz & conflict tests", () => {
  const BASE_TIME = 1_760_000_000_000;
  const cfg: SyncConfig = {
    url: "https://dav.example.com/todo",
    user: "u",
    password: "p",
    encrypt: false,
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(BASE_TIME);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1.6: two devices racing initial upload against empty WebDAV both keep their tasks via If-None-Match 412", async () => {
    const server = new MemoryWebdavServer();
    const devA = makeDevice("dev_a", server);
    const devB = makeDevice("dev_b", server);

    await devA.store.getState().init();
    await devB.store.getState().init();

    devA.store.getState().addTask({ listId: DEFAULT_LIST_ID, title: "Task from A" });
    devB.store.getState().addTask({ listId: DEFAULT_LIST_ID, title: "Task from B" });

    // Simulate A finishing first while B also saw 404 on its initial download:
    const innerTransport = server.transport();
    let bDownloadCount = 0;
    const racingTransportB: SyncTransport = {
      ...innerTransport,
      webdavDownload: async (...args) => {
        bDownloadCount += 1;
        if (bDownloadCount === 1) {
          const resA = await doSyncWith(
            devA.store.getState().db,
            cfg,
            devA.transport,
          );
          devA.store.setState({ db: resA.db });
          return null;
        }
        return innerTransport.webdavDownload(...args);
      },
    };

    const resB = await doSyncWith(
      devB.store.getState().db,
      cfg,
      racingTransportB,
    );
    devB.store.setState({ db: resB.db });

    // A syncs again to pull B's merged upload
    const resA2 = await doSyncWith(
      devA.store.getState().db,
      cfg,
      devA.transport,
    );
    devA.store.setState({ db: resA2.db });

    const titlesA = devA.store
      .getState()
      .db.tasks.filter((t) => !t.deletedAt)
      .map((t) => t.title)
      .sort();
    const titlesB = devB.store
      .getState()
      .db.tasks.filter((t) => !t.deletedAt)
      .map((t) => t.title)
      .sort();

    expect(titlesA).toEqual(["Task from A", "Task from B"]);
    expect(titlesB).toEqual(["Task from A", "Task from B"]);
  });

  it.each([
    { label: "strong ETags seed 42", weakEtags: false, seed: 42 },
    { label: "strong ETags seed 99", weakEtags: false, seed: 99 },
    { label: "weak ETags seed 1337", weakEtags: true, seed: 1337 },
    { label: "weak ETags seed 2026", weakEtags: true, seed: 2026 },
  ])(
    "converges cleanly across 150 random dual-device ops with ±30min clock skew ($label)",
    async ({ weakEtags, seed }) => {
      const rand = mulberry32(seed);
      const server = new MemoryWebdavServer({ weakEtags });
      const devA = makeDevice("dev_a", server);
      const devB = makeDevice("dev_b", server);

      await devA.store.getState().init();
      await devB.store.getState().init();

      // Seed initial shared baseline from devA's initialized DB
      const baseDb = structuredClone(devA.store.getState().db);
      baseDb.deviceId = "dev_a";
      baseDb.settings.webdavUrl = cfg.url;
      baseDb.settings.webdavUser = cfg.user;
      baseDb.settings.moveStarredToTop = true;
      devA.store.setState({ db: structuredClone(baseDb) });
      devB.store.setState({
        db: { ...structuredClone(baseDb), deviceId: "dev_b" },
      });

      const createdNeverDeletedIds = new Set<string>();
      const syncedDeletedIds = new Set<string>();

      const runWithClock = (offsetMs: number, fn: () => void) => {
        const current = Date.now();
        vi.setSystemTime(current + offsetMs);
        try {
          fn();
        } finally {
          vi.setSystemTime(current + 1_000);
        }
      };

      const syncDevice = async (dev: typeof devA, offsetMs: number) => {
        const current = Date.now();
        vi.setSystemTime(current + offsetMs);
        try {
          const res = await doSyncWith(dev.store.getState().db, cfg, dev.transport);
          dev.store.setState({ db: res.db });
        } finally {
          vi.setSystemTime(current + 1_000);
        }
      };

      // Device A is +30min ahead, Device B is -30min behind
      const devices = [
        { dev: devA, offsetMs: 30 * 60 * 1000, tag: "A" },
        { dev: devB, offsetMs: -30 * 60 * 1000, tag: "B" },
      ];

      for (let step = 0; step < 150; step++) {
        const pick = devices[rand() < 0.5 ? 0 : 1];
        const op = rand();

        if (op < 0.18) {
          // Add task to a random active list
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const activeLists = st.db.lists.filter((l) => !l.deletedAt);
            const targetList =
              activeLists[Math.floor(rand() * activeLists.length)]?.id ??
              DEFAULT_LIST_ID;
            const taskId = st.addTask({
              listId: targetList,
              title: `T-${pick.tag}-${step}`,
            });
            if (taskId) createdNeverDeletedIds.add(taskId);
          });
        } else if (op < 0.30) {
          // Edit title or toggle completion on an active task
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length === 0) return;
            const target = active[Math.floor(rand() * active.length)];
            if (rand() < 0.5) {
              st.updateTask(target.id, { title: `${target.title}*${pick.tag}` });
            } else {
              st.toggleComplete(target.id);
            }
          });
        } else if (op < 0.38) {
          // Toggle importance (with moveStarredToTop=true)
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length === 0) return;
            const target = active[Math.floor(rand() * active.length)];
            st.toggleImportance(target.id);
          });
        } else if (op < 0.46) {
          // Move task to another active list
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            const activeLists = st.db.lists.filter((l) => !l.deletedAt);
            if (active.length === 0 || activeLists.length < 2) return;
            const target = active[Math.floor(rand() * active.length)];
            const dest = activeLists[Math.floor(rand() * activeLists.length)];
            if (dest.id !== target.listId) {
              st.moveTask(target.id, dest.id);
            }
          });
        } else if (op < 0.54) {
          // Reorder active tasks
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length < 2) return;
            const ids = active.map((t) => t.id);
            const i = Math.floor(rand() * ids.length);
            const j = Math.floor(rand() * ids.length);
            if (i !== j) {
              const tmp = ids[i];
              ids[i] = ids[j];
              ids[j] = tmp;
              st.reorderTaskIds(ids);
            }
          });
        } else if (op < 0.60) {
          // Soft-delete a task
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length === 0) return;
            const target = active[Math.floor(rand() * active.length)];
            st.deleteTask(target.id);
            createdNeverDeletedIds.delete(target.id);
          });
        } else if (op < 0.68) {
          // Add list or group
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            if (rand() < 0.6) {
              const groups = st.db.groups.filter((g) => !g.deletedAt);
              const gid =
                groups.length > 0 && rand() < 0.5
                  ? groups[Math.floor(rand() * groups.length)].id
                  : undefined;
              st.addList(`L-${pick.tag}-${step}`, gid);
            } else {
              st.addGroup(`G-${pick.tag}-${step}`);
            }
          });
        } else if (op < 0.74) {
          // Delete a custom list (tests 1.7 orphan task repair across concurrent devices)
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const custom = st.db.lists.filter(
              (l) => !l.deletedAt && l.id !== DEFAULT_LIST_ID,
            );
            if (custom.length === 0) return;
            const target = custom[Math.floor(rand() * custom.length)];
            st.deleteList(target.id);
          });
        } else if (op < 0.79) {
          // Delete a group
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const activeGroups = st.db.groups.filter((g) => !g.deletedAt);
            if (activeGroups.length === 0) return;
            const target = activeGroups[Math.floor(rand() * activeGroups.length)];
            st.deleteGroup(target.id);
          });
        } else if (op < 0.84) {
          // Reorder groups
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const activeGroups = st.db.groups.filter((g) => !g.deletedAt);
            if (activeGroups.length < 2) return;
            const ids = activeGroups.map((g) => g.id).reverse();
            st.reorderGroups(ids);
          });
        } else {
          // Sync this device
          await syncDevice(pick.dev, pick.offsetMs);
          // Any task that is now deleted on BOTH devices must never resurrect
          const aTasks = devA.store.getState().db.tasks;
          const bTasks = devB.store.getState().db.tasks;
          for (const tA of aTasks) {
            if (!tA.deletedAt) continue;
            const tB = bTasks.find((t) => t.id === tA.id);
            if (tB?.deletedAt) syncedDeletedIds.add(tA.id);
          }
        }
      }

      // Final quiesce: A -> B -> A so both devices converge completely
      await syncDevice(devA, devices[0].offsetMs);
      await syncDevice(devB, devices[1].offsetMs);
      await syncDevice(devA, devices[0].offsetMs);

      const dbA = devA.store.getState().db;
      const dbB = devB.store.getState().db;

      // 1. Exact convergence between devices
      expect(canonicalFingerprint(dbA)).toEqual(canonicalFingerprint(dbB));

      // 1b. Zero uploads after convergence
      const versionAfterQuiesce = server.version;
      await syncDevice(devA, devices[0].offsetMs);
      await syncDevice(devB, devices[1].offsetMs);
      expect(server.version).toBe(versionAfterQuiesce);

      // 2. Zero active orphan tasks on both devices
      const activeListIdsA = new Set(
        dbA.lists.filter((l) => !l.deletedAt).map((l) => l.id),
      );
      for (const task of dbA.tasks.filter((t) => !t.deletedAt)) {
        expect(activeListIdsA.has(task.listId)).toBe(true);
      }

      // 3. Zero active orphan lists on both devices
      const activeGroupIdsA = new Set(
        dbA.groups.filter((g) => !g.deletedAt).map((g) => g.id),
      );
      for (const list of dbA.lists.filter((l) => !l.deletedAt)) {
        if (list.groupId) {
          expect(activeGroupIdsA.has(list.groupId)).toBe(true);
        }
      }

      // 4. Every task that was created and never deleted must still be present and active
      for (const id of createdNeverDeletedIds) {
        const taskA = dbA.tasks.find((t) => t.id === id);
        expect(taskA).toBeDefined();
        expect(taskA?.deletedAt).toBeUndefined();
      }
      // 5. No deletion already observed by both devices ever resurrected
      for (const id of syncedDeletedIds) {
        const taskA = dbA.tasks.find((t) => t.id === id);
        if (taskA) {
          expect(taskA.deletedAt).toBeDefined();
        }
      }
    },
  );

  it("3-device fuzz across 200 seeds (+30m, -30m, 0 clock skew) converges with zero uploads and zero orphans", async () => {
    const SEEDS = 200;
    const OPS_PER_SEED = 40;

    for (let seed = 1; seed <= SEEDS; seed++) {
      vi.setSystemTime(BASE_TIME + seed * 10_000_000);
      const rand = mulberry32(seed * 7919 + 17);
      const server = new MemoryWebdavServer({ weakEtags: seed % 2 === 0 });
      const devA = makeDevice("dev_a", server);
      const devB = makeDevice("dev_b", server);
      const devC = makeDevice("dev_c", server);

      await devA.store.getState().init();
      await devB.store.getState().init();
      await devC.store.getState().init();

      const baseDb = structuredClone(devA.store.getState().db);
      baseDb.deviceId = "dev_a";
      baseDb.settings.webdavUrl = cfg.url;
      baseDb.settings.webdavUser = cfg.user;
      baseDb.settings.moveStarredToTop = true;
      devA.store.setState({ db: structuredClone(baseDb) });
      devB.store.setState({ db: { ...structuredClone(baseDb), deviceId: "dev_b" } });
      devC.store.setState({ db: { ...structuredClone(baseDb), deviceId: "dev_c" } });

      const devices = [
        { dev: devA, offsetMs: 30 * 60 * 1000, tag: "A" },
        { dev: devB, offsetMs: -30 * 60 * 1000, tag: "B" },
        { dev: devC, offsetMs: 0, tag: "C" },
      ];

      const runWithClock = (offsetMs: number, fn: () => void) => {
        const current = Date.now();
        vi.setSystemTime(current + offsetMs);
        try {
          fn();
        } finally {
          vi.setSystemTime(current + 1_000);
        }
      };

      const syncDevice = async (dev: typeof devA, offsetMs: number) => {
        const current = Date.now();
        vi.setSystemTime(current + offsetMs);
        try {
          const res = await doSyncWith(dev.store.getState().db, cfg, dev.transport);
          dev.store.setState({ db: res.db });
        } finally {
          vi.setSystemTime(current + 1_000);
        }
      };

      for (let step = 0; step < OPS_PER_SEED; step++) {
        const pick = devices[Math.floor(rand() * 3)];
        const op = rand();

        if (op < 0.16) {
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const activeLists = st.db.lists.filter((l) => !l.deletedAt);
            const targetList =
              activeLists[Math.floor(rand() * activeLists.length)]?.id ??
              DEFAULT_LIST_ID;
            st.addTask({ listId: targetList, title: `T-${pick.tag}-${step}` });
          });
        } else if (op < 0.28) {
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length === 0) return;
            const target = active[Math.floor(rand() * active.length)];
            if (rand() < 0.5) {
              st.updateTask(target.id, { title: `${target.title}*${pick.tag}` });
            } else {
              st.toggleImportance(target.id);
            }
          });
        } else if (op < 0.36) {
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            const activeLists = st.db.lists.filter((l) => !l.deletedAt);
            if (active.length === 0 || activeLists.length < 2) return;
            const target = active[Math.floor(rand() * active.length)];
            const dest = activeLists[Math.floor(rand() * activeLists.length)];
            if (dest.id !== target.listId) st.moveTask(target.id, dest.id);
          });
        } else if (op < 0.44) {
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length < 2) return;
            const ids = active.map((t) => t.id);
            const i = Math.floor(rand() * ids.length);
            const j = Math.floor(rand() * ids.length);
            if (i !== j) {
              [ids[i], ids[j]] = [ids[j], ids[i]];
              st.reorderTaskIds(ids);
            }
          });
        } else if (op < 0.54) {
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            if (rand() < 0.65) {
              const groups = st.db.groups.filter((g) => !g.deletedAt);
              const gid =
                groups.length > 0 && rand() < 0.6
                  ? groups[Math.floor(rand() * groups.length)].id
                  : undefined;
              st.addList(`L-${pick.tag}-${step}`, gid);
            } else {
              st.addGroup(`G-${pick.tag}-${step}`);
            }
          });
        } else if (op < 0.64) {
          // Rename or delete a custom list (can trigger delete + concurrent edit revival!)
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const custom = st.db.lists.filter(
              (l) => !l.deletedAt && l.id !== DEFAULT_LIST_ID,
            );
            if (custom.length === 0) return;
            const target = custom[Math.floor(rand() * custom.length)];
            if (rand() < 0.55) {
              st.deleteList(target.id);
            } else {
              st.renameList(target.id, `${target.name}!${pick.tag}`);
            }
          });
        } else if (op < 0.72) {
          // Rename or delete a group
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const groups = st.db.groups.filter((g) => !g.deletedAt);
            if (groups.length === 0) return;
            const target = groups[Math.floor(rand() * groups.length)];
            if (rand() < 0.55) {
              st.deleteGroup(target.id);
            } else {
              st.renameGroup(target.id, `${target.name}!${pick.tag}`);
            }
          });
        } else if (op < 0.78) {
          // Add a step to a task (tests equal-order step sorting)
          runWithClock(pick.offsetMs, () => {
            const st = pick.dev.store.getState();
            const active = st.db.tasks.filter((t) => !t.deletedAt);
            if (active.length === 0) return;
            const target = active[Math.floor(rand() * active.length)];
            st.addStep(target.id, `S-${pick.tag}-${step}`);
          });
        } else {
          await syncDevice(pick.dev, pick.offsetMs);
        }
      }

      // Quiesce: A -> B -> C -> A -> B
      await syncDevice(devA, devices[0].offsetMs);
      await syncDevice(devB, devices[1].offsetMs);
      await syncDevice(devC, devices[2].offsetMs);
      await syncDevice(devA, devices[0].offsetMs);
      await syncDevice(devB, devices[1].offsetMs);

      const dbA = devA.store.getState().db;
      const dbB = devB.store.getState().db;
      const dbC = devC.store.getState().db;

      const fpA = canonicalFingerprint(dbA);
      const fpB = canonicalFingerprint(dbB);
      const fpC = canonicalFingerprint(dbC);
      expect(fpA, `seed ${seed} A vs B`).toEqual(fpB);
      expect(fpA, `seed ${seed} A vs C`).toEqual(fpC);

      // Zero uploads on subsequent syncs across all 3 devices
      const versionAfterQuiesce = server.version;
      await syncDevice(devA, devices[0].offsetMs);
      await syncDevice(devB, devices[1].offsetMs);
      await syncDevice(devC, devices[2].offsetMs);
      expect(server.version, `seed ${seed} zero uploads after convergence`).toBe(
        versionAfterQuiesce,
      );

      // Zero orphan active tasks
      const activeListIds = new Set(
        dbA.lists.filter((l) => !l.deletedAt).map((l) => l.id),
      );
      for (const task of dbA.tasks.filter((t) => !t.deletedAt)) {
        expect(activeListIds.has(task.listId), `seed ${seed} orphan task`).toBe(true);
      }
    }
  }, 30_000);

  it("complete / uncomplete / trash / purge / backup restore converge on 3 devices", async () => {
    for (let seed = 1; seed <= 120; seed++) {
      vi.setSystemTime(BASE_TIME + seed * 10_000_000);
      const rand = mulberry32(seed * 104729 + 3);
      const server = new MemoryWebdavServer({ weakEtags: seed % 2 === 0 });
      const devices = await Promise.all(
        [30, -30, 0].map(async (minutes, i) => {
          const dev = makeDevice(`dev_${i}`, server);
          await dev.store.getState().init();
          return { ...dev, offset: minutes * 60_000, backup: null as DB | null };
        }),
      );
      const at = async (d: (typeof devices)[number], fn: () => unknown) => {
        const current = Date.now();
        vi.setSystemTime(current + d.offset);
        await fn();
        vi.setSystemTime(current + 1_000);
      };
      const sync = (d: (typeof devices)[number]) =>
        at(d, async () => {
          const res = await doSyncWith(d.store.getState().db, cfg, d.adapter);
          d.store.setState({ db: res.db });
        });
      const any = <T>(items: T[]): T | undefined => items[Math.floor(rand() * items.length)];

      let expired = false;
      for (let step = 0; step < 60; step++) {
        const d = any(devices)!;
        const st = d.store.getState();
        const live = st.db.tasks.filter((t) => !t.deletedAt);
        const trash = st.db.tasks.filter((t) => t.deletedAt && !t.purged);
        const op = rand();
        if (op < 0.2) {
          await at(d, () => {
            const id = st.addTask({
              listId: DEFAULT_LIST_ID,
              title: `T${step}`,
              dueDate: "2025-10-09",
              recurrence: rand() < 0.6 ? { freq: "daily", interval: 1 } : undefined,
            })!;
            st.addStep(id, "secret");
          });
        } else if (op < 0.4) {
          const t = any(live);
          if (t) await at(d, () => st.toggleComplete(t.id));
        } else if (op < 0.45) {
          await at(d, () => st.batchComplete(live.slice(0, 3).map((t) => t.id), true));
        } else if (op < 0.53) {
          const t = any(live);
          if (t) await at(d, () => (rand() < 0.5 ? st.addStep(t.id, `S${step}`) : st.updateTask(t.id, { notes: `N${step}` })));
        } else if (op < 0.62) {
          const t = any(live);
          if (t) await at(d, () => st.deleteTask(t.id));
        } else if (op < 0.67) {
          const t = any(trash);
          if (t) await at(d, () => st.restoreTask(t.id));
        } else if (op < 0.72) {
          const t = any(trash);
          if (t) await at(d, () => st.purgeTask(t.id));
        } else if (op < 0.74) {
          await at(d, () => st.emptyTrash());
        } else if (op < 0.77) {
          d.backup = structuredClone(st.db);
        } else if (op < 0.79) {
          const backup = d.backup;
          if (backup) await at(d, () => st.replaceDb(prepareBackupRestore(st.db, backup).db));
        } else if (op < 0.8 && !expired) {
          // 回收站到期，触发自动清空。只跳一次：累计超过 60 天会让删除记录本身过期
          expired = true;
          vi.setSystemTime(Date.now() + TRASH_RETENTION_MS + 1);
        } else {
          await sync(d);
        }
      }
      for (let round = 0; round < 3; round++) for (const d of devices) await sync(d);
      const version = server.version;
      for (const d of devices) await sync(d);
      expect(server.version, `seed ${seed} extra upload`).toBe(version);
      const [a, b, c] = devices.map((d) => fingerprint(d.store.getState().db));
      expect(b, `seed ${seed}`).toBe(a);
      expect(c, `seed ${seed}`).toBe(a);
      for (const t of devices[0].store.getState().db.tasks) {
        if (!t.purged) continue;
        expect([t.title, t.notes, t.steps]).toEqual(["", undefined, []]);
      }
      const keys = devices[0].store.getState().db.tasks
        .filter((t) => !t.deletedAt && t.occurrenceKey)
        .map((t) => t.occurrenceKey);
      expect(new Set(keys).size, `seed ${seed} duplicate occurrence`).toBe(keys.length);
    }
  }, 30_000);
});
