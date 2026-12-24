import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  createTodoStore,
  setActiveLocale,
  t,
  type PlatformAdapter,
} from "@macrohard-todo/core";

const encode = (pass: string, plain: string) =>
  btoa(`MHT1${encodeURIComponent(JSON.stringify([pass, plain]))}`);
function decode(pass: string, payload: string): string {
  const [used, plain] = JSON.parse(decodeURIComponent(atob(payload).slice(4))) as [string, string];
  if (used !== pass) throw new Error("wrong key");
  return plain;
}

/** 严格按 ETag 工作的内存 WebDAV；beforeUpload 用来模拟别的设备抢先写入 */
class Server {
  body: string | null = null;
  version = 0;
  uploads = 0;
  failUpload = false;
  beforeUpload: (() => void) | null = null;
  get etag() {
    return `"v${this.version}"`;
  }
  write(body: string) {
    this.body = body;
    this.version += 1;
  }
  get mode() {
    if (this.body === null) return "empty";
    return this.body.startsWith("{") ? "plain" : "encrypted";
  }
}

async function device(server: Server, id: string) {
  const secrets = new Map([["webdav-password", "p"]]);
  const kv = new Map([["mht-device-id", id]]);
  const adapter = {
    loadDb: async () => ({ db: null, path: id, status: "not_found" }),
    saveDb: async () => {},
    kvGet: async (k: string) => kv.get(k) ?? null,
    kvSet: async (k: string, v: string) => void kv.set(k, v),
    secretGet: async (k: string) => secrets.get(k) ?? null,
    secretSet: async (k: string, v: string) => void secrets.set(k, v),
    secretDelete: async (k: string) => void secrets.delete(k),
    attachmentExists: async () => false,
    cryptoEncrypt: async (pass: string, plain: string) => encode(pass, plain),
    cryptoDecrypt: async (pass: string, payload: string) => decode(pass, payload),
    webdavMkcol: async () => ({ status: 201 }),
    webdavDownload: async () =>
      server.body === null ? null : { body: server.body, etag: server.etag },
    webdavUpload: async (
      _url: string,
      _user: string,
      _pass: string,
      body: string,
      ifMatch?: string | null,
      ifNoneMatch?: boolean,
    ) => {
      const hook = server.beforeUpload;
      server.beforeUpload = null;
      hook?.();
      if (server.failUpload) throw new Error("offline");
      if (ifNoneMatch ? server.body !== null : ifMatch && ifMatch !== server.etag) {
        return { status: 412, precondition: true };
      }
      server.write(body);
      server.uploads += 1;
      return { status: 204, precondition: false };
    },
  } as unknown as PlatformAdapter;
  const store = createTodoStore(adapter);
  await store.getState().init();
  store.getState().updateSettings({ webdavUrl: "https://dav.example.com/x", webdavUser: "u" });
  return {
    store,
    secrets,
    add: (title: string) => store.getState().addTask({ listId: DEFAULT_LIST_ID, title }),
    sync: () => store.getState().syncNow(),
    save: (encrypt: boolean, passphrase = "") => store.getState().syncWithEncryption(encrypt, passphrase),
    titles: () => store.getState().db.tasks.filter((x) => !x.deletedAt).map((x) => x.title).sort(),
    status: () => store.getState().sync,
    encrypted: () => Boolean(store.getState().db.settings.webdavEncrypt),
    pass: () => secrets.get("sync-passphrase"),
  };
}

describe("2.4 end-to-end encryption state changes", () => {
  let server: Server;
  let a: Awaited<ReturnType<typeof device>>;
  let b: Awaited<ReturnType<typeof device>>;

  beforeEach(async () => {
    vi.useFakeTimers();
    setActiveLocale("zh-CN");
    server = new Server();
    a = await device(server, "dev_a");
    b = await device(server, "dev_b");
    a.add("from a");
    await a.sync();
    await b.sync();
    expect(b.titles()).toEqual(["from a"]);
  });
  afterEach(() => vi.useRealTimers());

  it("turning encryption on re-uploads even when nothing else changed", async () => {
    expect(server.mode).toBe("plain");
    await a.save(true, "k1");
    expect(a.status().error).toBeNull();
    expect(server.mode).toBe("encrypted");
    expect([a.encrypted(), a.pass()]).toEqual([true, "k1"]);
    const uploads = server.uploads;
    await a.sync();
    expect(server.uploads).toBe(uploads);
  });

  it("other devices stop, explain, and continue after entering the passphrase", async () => {
    await a.save(true, "k1");
    b.add("from b");
    const before = server.body;
    await b.sync();
    expect(b.status()).toMatchObject({ encryptionIssue: "remote_encrypted", error: t("sync.issueRemoteEncrypted") });
    expect(server.body).toBe(before);

    await b.save(true, "typo");
    expect(b.status().encryptionIssue).toBe("wrong_passphrase");
    expect([b.encrypted(), b.pass(), server.body]).toEqual([false, undefined, before]);

    await b.save(true, "k1");
    expect(b.status().error).toBeNull();
    expect([b.encrypted(), b.pass()]).toEqual([true, "k1"]);
    await a.sync();
    expect(a.titles()).toEqual(["from a", "from b"]);
  });

  it("changing the passphrase re-encrypts, and other devices adopt it without touching the remote", async () => {
    await a.save(true, "k1");
    await b.sync();
    await b.save(true, "k1");
    await a.save(true, "k2");
    expect(decode("k2", server.body!)).toContain("from a");
    const before = server.body;
    await b.sync();
    expect(b.status().encryptionIssue).toBe("wrong_passphrase");
    await b.save(true, "k2");
    expect(b.status().error).toBeNull();
    expect([b.pass(), server.body]).toEqual(["k2", before]);
  });

  it("turning encryption off uploads plain text and clears the passphrase; others can follow or re-encrypt", async () => {
    await a.save(true, "k1");
    await b.sync();
    await b.save(true, "k1");
    await a.save(false);
    expect([server.mode, a.encrypted(), a.pass()]).toEqual(["plain", false, undefined]);

    await b.sync();
    expect(b.status().encryptionIssue).toBe("remote_plain");
    expect(server.mode).toBe("plain");
    await b.save(false);
    expect(b.status().error).toBeNull();
    expect([server.mode, b.encrypted(), b.pass()]).toEqual(["plain", false, undefined]);
  });

  it("offers to encrypt a remote left in plain text by an older version", async () => {
    a.secrets.set("sync-passphrase", "k1");
    a.store.getState().updateSettings({ webdavEncrypt: true });
    await a.sync();
    expect(a.status().encryptionIssue).toBe("remote_plain");
    expect(server.mode).toBe("plain");
    await a.save(true, "k1");
    expect(a.status().error).toBeNull();
    expect(server.mode).toBe("encrypted");
  });

  it("keeps the local setting when the upload fails", async () => {
    server.failUpload = true;
    await a.save(true, "k1");
    expect(a.status().error).toContain("offline");
    expect([server.mode, a.encrypted(), a.pass()]).toEqual(["plain", false, undefined]);
  });

  it("merges a concurrent write instead of overwriting it while switching", async () => {
    const remote = JSON.parse(server.body!) as { tasks: { id: string; title: string }[] };
    remote.tasks.push({ ...remote.tasks[0], id: "other", title: "concurrent" });
    server.beforeUpload = () => server.write(JSON.stringify(remote));
    await a.save(true, "k1");
    expect(a.status().error).toBeNull();
    expect(a.titles()).toEqual(["concurrent", "from a"]);
    expect(decode("k1", server.body!)).toContain("concurrent");
  });

  it("never overwrites a remote it cannot recognise", async () => {
    for (const body of ["<html>error</html>", "{broken", "aGVsbG8gd29ybGQ="]) {
      server.write(body);
      a.add(body);
      await a.sync();
      expect(a.status().error).toContain(t("sync.errCorruptRemote"));
      await a.save(true, "k1");
      expect(a.status().error).toContain(t("sync.errCorruptRemote"));
      expect(server.body).toBe(body);
      expect(a.encrypted()).toBe(false);
    }
  });
});
