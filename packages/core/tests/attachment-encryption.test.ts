import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  createTodoStore,
  parseWebdavListing,
  setActiveLocale,
  t,
  type Attachment,
  type PlatformAdapter,
} from "@dolatodo/core";

const DAY = 86400000;
/** 假加密：真实格式由 Rust 和 mobileCrypto 的测试保证，这里只看用了哪个口令 */
const seal = (pass: string, plain: string) => btoa(`MHT1${JSON.stringify([pass, plain])}`);
function open(passes: string[], payload: string): string {
  const [used, plain] = JSON.parse(atob(payload).slice(4)) as [string, string];
  if (!passes.includes(used)) throw new Error("wrong key");
  return plain;
}
const isSealed = (b64: string) => atob(b64).startsWith("MHT1");

class Server {
  json: string | null = null;
  version = 0;
  files = new Map<string, { b64: string; modified: number }>();
  binaryPuts: string[] = [];
  failPut = new Set<string>();
  listStatus = 207;
  extraEntries = "";
}

const ROOT = "https://dav.example.com/x/DoLaToDo/";

async function device(server: Server, id: string) {
  const secrets = new Map([["webdav-password", "p"]]);
  const kv = new Map([["mht-device-id", id]]);
  const local = new Map<string, string>();
  const rel = (url: string) => url.replace(ROOT, "");
  const adapter = {
    loadDb: async () => ({ db: null, path: id, status: "not_found" }),
    saveDb: async () => {},
    kvGet: async (k: string) => kv.get(k) ?? null,
    kvSet: async (k: string, v: string) => void kv.set(k, v),
    secretGet: async (k: string) => secrets.get(k) ?? null,
    secretSet: async (k: string, v: string) => void secrets.set(k, v),
    secretDelete: async (k: string) => void secrets.delete(k),
    attachmentAdd: async (src: string): Promise<Attachment> => {
      const relPath = `attachments/att_${src}.txt`;
      local.set(relPath, btoa(`content of ${src}`));
      return { id: src, name: src, size: 1, relPath, updatedAt: Date.now() } as Attachment;
    },
    attachmentExists: async (p: string) => local.has(p),
    attachmentRead: async (p: string) => local.get(p)!,
    attachmentSave: async (p: string, b64: string) => void local.set(p, b64),
    cryptoEncrypt: async (pass: string, plain: string) => btoa(`MHT1${encodeURIComponent(JSON.stringify([pass, plain]))}`),
    cryptoDecrypt: async (pass: string, payload: string) => {
      const [used, plain] = JSON.parse(decodeURIComponent(atob(payload).slice(4))) as [string, string];
      if (used !== pass) throw new Error("wrong key");
      return plain;
    },
    webdavMkcol: async () => ({ status: 201 }),
    webdavDownload: async () =>
      server.json === null ? null : { body: server.json, etag: `"v${server.version}"` },
    webdavUpload: async (_u: string, _n: string, _p: string, body: string) => {
      server.json = body;
      server.version += 1;
      return { status: 204, precondition: false };
    },
    webdavUploadBinary: async (url: string, _u: string, _p: string, b64: string, pass?: string) => {
      if (server.failPut.has(rel(url))) throw new Error("offline");
      server.binaryPuts.push(rel(url));
      server.files.set(rel(url), { b64: pass ? seal(pass, b64) : b64, modified: Date.now() });
      return { status: 201 };
    },
    webdavDownloadBinary: async (url: string, _u: string, _p: string, passes?: string[]) => {
      const file = server.files.get(rel(url));
      if (!file) return null;
      return passes?.length && isSealed(file.b64) ? open(passes, file.b64) : file.b64;
    },
    webdavPropfind: async (url: string) => ({
      status: server.listStatus,
      body: `<d:multistatus xmlns:d="DAV:"><d:response><d:href>${url.replace("https://dav.example.com", "")}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>${[...server.files]
        .map(
          ([p, f]) =>
            `<d:response><d:href>/x/DoLaToDo/${p}</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>10</d:getcontentlength><d:getlastmodified>${new Date(f.modified).toUTCString()}</d:getlastmodified></d:prop></d:propstat></d:response>`,
        )
        .join("")}${server.extraEntries}</d:multistatus>`,
    }),
    webdavDelete: async (url: string) => {
      const had = server.files.delete(rel(url));
      return { status: had ? 204 : 404 };
    },
  } as unknown as PlatformAdapter;
  const store = createTodoStore(adapter);
  await store.getState().init();
  store.getState().updateSettings({ webdavUrl: "https://dav.example.com/x", webdavUser: "u" });
  return {
    store,
    secrets,
    kv,
    local,
    /** 新建一个带附件的任务，返回附件路径 */
    attach: async (name: string) => {
      store.getState().addTask({ listId: DEFAULT_LIST_ID, title: name });
      const task = store.getState().db.tasks.find((x) => x.title === name)!;
      await store.getState().addAttachment(task.id, name);
      return `attachments/att_${name}.txt`;
    },
    purge: (name: string) => {
      const task = store.getState().db.tasks.find((x) => x.title === name)!;
      store.getState().deleteTask(task.id);
      store.getState().purgeTask(task.id);
    },
    sync: () => store.getState().syncNow(),
    save: (encrypt: boolean, pass = "") => store.getState().syncWithEncryption(encrypt, pass),
    ensure: (p: string) => store.getState().ensureAttachment(p),
    status: () => store.getState().sync,
  };
}

describe("attachments follow the end-to-end encryption setting", () => {
  let server: Server;
  let a: Awaited<ReturnType<typeof device>>;
  let b: Awaited<ReturnType<typeof device>>;

  beforeEach(async () => {
    vi.useFakeTimers();
    setActiveLocale("zh-CN");
    server = new Server();
    a = await device(server, "dev_a");
    b = await device(server, "dev_b");
  });
  afterEach(() => vi.useRealTimers());

  it("encrypts new attachments and other devices can open them", async () => {
    await a.save(true, "k1");
    const path = await a.attach("one");
    await a.sync();
    expect(isSealed(server.files.get(path)!.b64)).toBe(true);
    await b.sync();
    await b.save(true, "k1");
    expect(await b.ensure(path)).toBe(true);
    expect(b.local.get(path)).toBe(a.local.get(path));
  });

  it("re-uploads existing attachments when switching on, changing the passphrase and switching off", async () => {
    const mine = await a.attach("mine");
    await a.sync();
    await b.sync();
    const theirs = await b.attach("theirs");
    await b.sync();
    await a.sync();
    expect(a.local.has(theirs)).toBe(false);

    await a.save(true, "k1");
    for (const p of [mine, theirs]) expect(open(["k1"], server.files.get(p)!.b64)).toBeTruthy();
    // 转换只经过内存，不会顺便把别人的附件存到本机
    expect(a.local.has(theirs)).toBe(false);

    await a.save(true, "k2");
    for (const p of [mine, theirs]) expect(open(["k2"], server.files.get(p)!.b64)).toBeTruthy();

    await a.save(false);
    expect(server.files.get(mine)!.b64).toBe(a.local.get(mine));
    expect(server.files.get(theirs)!.b64).toBe(b.local.get(theirs));
    expect([...a.secrets.keys()]).toEqual(["webdav-password"]);

    const puts = server.binaryPuts.length;
    await a.sync();
    expect(server.binaryPuts.length).toBe(puts);
  });

  it("resumes unfinished re-encryption on the next sync and keeps files readable meanwhile", async () => {
    await b.sync();
    const theirs = await b.attach("theirs");
    const other = await b.attach("other");
    await b.sync();
    await a.save(true, "k1");
    server.failPut.add(theirs);
    await a.save(true, "k2");
    expect(open(["k2"], server.files.get(other)!.b64)).toBeTruthy();
    expect(open(["k1"], server.files.get(theirs)!.b64)).toBeTruthy();
    expect(a.status().error).toBeNull();
    expect(a.status().message).toContain(t("sync.attachmentsPending", { n: 1 }));
    expect(await a.ensure(theirs)).toBe(true);

    a.local.delete(theirs);
    server.failPut.clear();
    await a.sync();
    expect(open(["k2"], server.files.get(theirs)!.b64)).toBeTruthy();
    expect(a.status().message).not.toContain(t("sync.attachmentsPending", { n: 1 }));
    expect([...a.secrets.keys()].sort()).toEqual(["sync-passphrase", "webdav-password"]);
  });

  it("one failing attachment does not block the others or forget what was uploaded", async () => {
    const bad = await a.attach("bad");
    const good = await a.attach("good");
    server.failPut.add(bad);
    await a.sync();
    expect([...server.files.keys()]).toEqual([good]);
    server.failPut.clear();
    await a.sync();
    expect(server.binaryPuts).toEqual([good, bad]);
  });

  it("never saves an encrypted file it cannot open", async () => {
    const path = await a.attach("one");
    await a.save(true, "k1");
    await b.sync();
    expect(await b.ensure(path)).toBe(false);
    expect(b.local.has(path)).toBe(false);
  });

  it("still opens attachments uploaded in plain text by an older version", async () => {
    await a.save(true, "k1");
    server.files.set("attachments/att_old.txt", { b64: btoa("old"), modified: 0 });
    expect(await a.ensure("attachments/att_old.txt")).toBe(true);
    expect(a.local.get("attachments/att_old.txt")).toBe(btoa("old"));
  });

  it("uploads attachments again after the remote folder was removed", async () => {
    const path = await a.attach("one");
    await a.sync();
    server.json = null;
    server.files.clear();
    await a.sync();
    expect([...server.files.keys()]).toEqual([path]);
  });
});

describe("cleaning unused attachments on the server", () => {
  let server: Server;
  let a: Awaited<ReturnType<typeof device>>;

  beforeEach(async () => {
    vi.useFakeTimers();
    setActiveLocale("zh-CN");
    server = new Server();
    a = await device(server, "dev_a");
  });
  afterEach(() => vi.useRealTimers());

  it("lists and deletes only files that are unused and older than 30 days", async () => {
    const used = await a.attach("used");
    const gone = await a.attach("gone");
    await a.sync();
    vi.setSystemTime(Date.now() + 31 * DAY);
    a.purge("gone");
    const recent = await a.attach("recent");
    await a.sync();
    a.purge("recent");
    server.files.set("attachments/my photo.jpg", { b64: "", modified: 0 });

    const found = await a.store.getState().scanRemoteAttachments();
    expect(found).toEqual([{ relPath: gone, size: 10 }]);
    expect(server.files.has(gone)).toBe(true);
    expect(await a.store.getState().deleteRemoteAttachments([gone, used])).toBe(1);
    expect([...server.files.keys()].sort()).toEqual([recent, "attachments/my photo.jpg", used].sort());
  });

  it("uploads a file again if its task comes back after the cleanup", async () => {
    const path = await a.attach("one");
    await a.sync();
    const before = a.store.getState().db;
    vi.setSystemTime(Date.now() + 31 * DAY);
    a.purge("one");
    await a.sync();
    await a.store.getState().deleteRemoteAttachments([path]);
    expect(server.files.size).toBe(0);
    const now = Date.now() + 1000;
    a.store.getState().replaceDb({
      ...before,
      tasks: before.tasks.map((x) => ({ ...x, updatedAt: now })),
    });
    await a.sync();
    expect([...server.files.keys()]).toEqual([path]);
  });

  it("explains when the server cannot list files or the sync failed", async () => {
    server.listStatus = 405;
    await expect(a.store.getState().scanRemoteAttachments()).rejects.toThrow(t("sync.cleanUnsupported"));
    server.listStatus = 404;
    expect(await a.store.getState().scanRemoteAttachments()).toEqual([]);
    server.json = "{broken";
    await expect(a.store.getState().scanRemoteAttachments()).rejects.toThrow(t("sync.errCorruptRemote"));
  });
});

describe("parseWebdavListing", () => {
  it("reads other namespace prefixes and encoded paths, and skips folders", () => {
    const xml = `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:" xmlns:lp1="DAV:">
<D:response><D:href>/dav/attachments/</D:href><D:propstat><D:prop><lp1:resourcetype><D:collection/></lp1:resourcetype></D:prop></D:propstat></D:response>
<D:response xmlns:x="y"><D:href>https://h/dav/attachments/a%20b&amp;c.txt</D:href><D:propstat><D:prop><lp1:resourcetype/><lp1:getcontentlength>42</lp1:getcontentlength><lp1:getlastmodified>Fri, 25 Dec 2026 00:00:00 GMT</lp1:getlastmodified></D:prop></D:propstat></D:response>
<response><href>/dav/attachments/%E0%A4%A.txt</href></response></D:multistatus>`;
    expect(parseWebdavListing(xml)).toEqual([
      { name: "a b&c.txt", size: 42, modified: Date.UTC(2026, 11, 25) },
    ]);
  });
});
