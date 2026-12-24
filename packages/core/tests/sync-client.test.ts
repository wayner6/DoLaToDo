import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LIST_ID,
  createDB,
  createTask,
  doSyncWith,
  isInsecureWebdavUrl,
  setActiveLocale,
  t,
  type DB,
  type SyncConfig,
  type SyncTransport,
  type WebdavDownloadResult,
  type WebdavUploadResult,
} from "@macrohard-todo/core";

function makeCfg(over: Partial<SyncConfig> = {}): SyncConfig {
  return {
    url: "https://dav.example.com/root",
    user: "alice",
    password: "secret",
    encrypt: false,
    ...over,
  };
}

/** 与真实密文一样以 Base64("MHT1"...) 开头，内容不真正加密 */
function enc(plain: string): string {
  return btoa(`MHT1${encodeURIComponent(plain)}`);
}

function makeTransport(over: Partial<SyncTransport> = {}): SyncTransport {
  return {
    cryptoEncrypt: vi.fn(async (_pass, plain) => enc(plain)),
    cryptoDecrypt: vi.fn(async (_pass, cipher) => {
      const raw = atob(cipher);
      if (!raw.startsWith("MHT1")) throw new Error("bad cipher");
      return decodeURIComponent(raw.slice(4));
    }),
    webdavTest: vi.fn(async () => ({ status: 200 })),
    webdavDownload: vi.fn(async (): Promise<WebdavDownloadResult | null> => null),
    webdavUpload: vi.fn(
      async (): Promise<WebdavUploadResult> => ({ status: 201, precondition: false }),
    ),
    webdavMkcol: vi.fn(async () => ({ status: 201 })),
    webdavUploadBinary: vi.fn(async () => ({ status: 200 })),
    webdavDownloadBinary: vi.fn(async () => null),
    ...over,
  };
}

describe("4.2 / 4.3 privacy", () => {
  it("只把公网上的 http 地址当作不安全", () => {
    for (const url of [
      "http://dav.example.com/dav/",
      " HTTP://dav.example.com:8080",
      "http://8.8.8.8/dav",
      "http://172.32.0.1/",
      "http://user:pw@dav.example.com/",
      "http://192.168.1.2.example.com/",
      "http://[2001:db8::1]/dav",
    ]) {
      expect(isInsecureWebdavUrl(url), url).toBe(true);
    }
    for (const url of [
      "https://dav.example.com/",
      "http://localhost:5005/",
      "http://127.0.0.1/",
      "http://192.168.1.2:5005/dav",
      "http://172.16.0.9/",
      "http://100.100.1.1/",
      "http://nas/dav",
      "http://nas.local/",
      "http://[::1]:80/",
      "http://[fd00::1]/",
      "",
    ]) {
      expect(isInsecureWebdavUrl(url), url).toBe(false);
    }
  });

  it("上传时不带账号和界面设置，同步后本机设置不变", async () => {
    const local = createDB("dev_a");
    local.settings = {
      ...local.settings,
      webdavUrl: "https://dav.example.com/root",
      webdavUser: "alice",
      profileName: "Alice",
      reminderEnabled: false,
    };
    const upload = vi.fn(
      async (..._args: unknown[]): Promise<WebdavUploadResult> => ({ status: 201, precondition: false }),
    );
    const outcome = await doSyncWith(local, makeCfg(), makeTransport({ webdavUpload: upload }));
    const body = String(upload.mock.calls[0][3]);
    expect(JSON.parse(body).settings).toMatchObject({ reminderEnabled: false });
    expect(body).not.toContain("alice");
    expect(body).not.toContain("Alice");
    expect(outcome.db.settings).toEqual(local.settings);
  });
});

describe("doSyncWith", () => {
  it("首次同步（远端不存在）时创建目录并上传本地文档", async () => {
    setActiveLocale("zh-CN");
    const local = createDB("dev_a");
    local.tasks.push(
      createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "首条任务", order: 0 }),
    );
    const transport = makeTransport();

    const outcome = await doSyncWith(local, makeCfg(), transport);

    expect(transport.webdavMkcol).toHaveBeenCalledTimes(3);
    expect(transport.webdavMkcol).toHaveBeenNthCalledWith(
      1,
      "https://dav.example.com/root/",
      "alice",
      "secret",
    );
    expect(transport.webdavMkcol).toHaveBeenNthCalledWith(
      2,
      "https://dav.example.com/root/MacroHardTodo/",
      "alice",
      "secret",
    );
    expect(transport.webdavMkcol).toHaveBeenNthCalledWith(
      3,
      "https://dav.example.com/root/MacroHardTodo/attachments",
      "alice",
      "secret",
    );
    expect(transport.webdavUpload).toHaveBeenCalledTimes(1);
    expect(transport.webdavUpload).toHaveBeenCalledWith(
      "https://dav.example.com/root/MacroHardTodo/data.json",
      "alice",
      "secret",
      expect.any(String),
      undefined,
      true,
    );
    const body = JSON.parse(vi.mocked(transport.webdavUpload).mock.calls[0][3]);
    expect({ ...body, settings: null }).toEqual(
      JSON.parse(JSON.stringify({ ...local, settings: null })),
    );
    expect(outcome.uploaded).toBe(true);
    expect(outcome.message).toBe(t("sync.createdAndUploaded"));
    expect(outcome.db.tasks.map((task) => task.title)).toEqual(["首条任务"]);
  });

  it("MKCOL 失败时容错继续同步，且自定义 .json 路径只建父目录与 attachments", async () => {
    const local = createDB("dev_a");
    const transport = makeTransport({
      webdavMkcol: vi.fn(async () => {
        throw new Error("405 Method Not Allowed");
      }),
    });

    const outcome = await doSyncWith(
      local,
      makeCfg({ url: "https://dav.example.com/custom/my.json" }),
      transport,
    );

    expect(transport.webdavMkcol).toHaveBeenCalledTimes(2);
    expect(transport.webdavMkcol).toHaveBeenNthCalledWith(
      1,
      "https://dav.example.com/custom/",
      "alice",
      "secret",
    );
    expect(transport.webdavMkcol).toHaveBeenNthCalledWith(
      2,
      "https://dav.example.com/custom/attachments",
      "alice",
      "secret",
    );
    expect(outcome.uploaded).toBe(true);
  });

  it("远端已与合并结果一致时跳过上传并更新本地状态", async () => {
    setActiveLocale("en");
    const base = createDB("dev_a");
    const remote: DB = {
      ...base,
      deviceId: "dev_b",
      tasks: [
        createTask("dev_b", {
          id: "t_remote",
          listId: DEFAULT_LIST_ID,
          title: "From mobile",
          order: 0,
        }),
      ],
    };

    const transport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: JSON.stringify(remote),
        etag: '"etag-1"',
      })),
    });

    const outcome = await doSyncWith(base, makeCfg(), transport);

    expect(outcome.uploaded).toBe(false);
    expect(outcome.message).toBe(t("sync.upToDate"));
    expect(transport.webdavUpload).not.toHaveBeenCalled();
    expect(outcome.db.tasks.map((task) => task.title)).toEqual(["From mobile"]);
    expect(outcome.db.deviceId).toBe("dev_a");
  });

  it("本地与远端各有新增任务时合并并携带 If-Match ETag 上传", async () => {
    setActiveLocale("zh-CN");
    const base = createDB("dev_a");
    const local: DB = {
      ...base,
      tasks: [
        createTask("dev_a", {
          id: "t_local",
          listId: DEFAULT_LIST_ID,
          title: "桌面任务",
          order: 0,
        }),
      ],
    };
    const remote: DB = {
      ...base,
      deviceId: "dev_b",
      tasks: [
        createTask("dev_b", {
          id: "t_remote",
          listId: DEFAULT_LIST_ID,
          title: "手机任务",
          order: 1,
        }),
      ],
    };

    const transport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: JSON.stringify(remote),
        etag: '"v1"',
      })),
    });

    const outcome = await doSyncWith(local, makeCfg(), transport);

    expect(outcome.uploaded).toBe(true);
    expect(outcome.message).toBe(t("sync.mergedAndUploaded"));
    expect(outcome.db.tasks.map((task) => task.title).sort()).toEqual([
      "手机任务",
      "桌面任务",
    ]);
    expect(transport.webdavUpload).toHaveBeenCalledWith(
      "https://dav.example.com/root/MacroHardTodo/data.json",
      "alice",
      "secret",
      expect.any(String),
      '"v1"',
    );
  });

  it("启用端到端加密时，拉取自动解密且上传自动加密", async () => {
    const base = createDB("dev_a");
    const local: DB = {
      ...base,
      tasks: [
        createTask("dev_a", {
          id: "t_local",
          listId: DEFAULT_LIST_ID,
          title: "本地机密",
          order: 0,
        }),
      ],
    };
    const remote: DB = {
      ...base,
      deviceId: "dev_b",
      tasks: [
        createTask("dev_b", {
          id: "t_remote",
          listId: DEFAULT_LIST_ID,
          title: "远端机密",
          order: 1,
        }),
      ],
    };

    const transport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: enc(JSON.stringify(remote)),
        etag: '"enc-1"',
      })),
    });

    const outcome = await doSyncWith(
      local,
      makeCfg({ encrypt: true, passphrase: "my-secret-passphrase" }),
      transport,
    );

    expect(transport.cryptoDecrypt).toHaveBeenCalledWith(
      "my-secret-passphrase",
      enc(JSON.stringify(remote)),
    );
    expect(transport.cryptoEncrypt).toHaveBeenCalledWith(
      "my-secret-passphrase",
      expect.stringContaining("本地机密"),
    );
    expect(transport.webdavUpload).toHaveBeenCalledWith(
      expect.any(String),
      "alice",
      "secret",
      expect.stringMatching(/^TUhUM/),
      '"enc-1"',
    );
    expect(outcome.uploaded).toBe(true);
    expect(outcome.db.tasks).toHaveLength(2);
  });

  it("远端为密文但未配置口令时抛出明确错误", async () => {
    setActiveLocale("en");
    const transport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: enc("{}"),
        etag: '"e1"',
      })),
    });

    await expect(
      doSyncWith(createDB("dev_a"), makeCfg({ encrypt: false }), transport),
    ).rejects.toThrow(t("sync.issueRemoteEncrypted"));
  });

  it("解密后不是合法 JSON 或缺少 lists/tasks 字段时拒绝同步", async () => {
    setActiveLocale("en");
    const badDecryptTransport = makeTransport({
      webdavDownload: vi.fn(async () => ({ body: enc("not-json"), etag: '"e1"' })),
    });
    await expect(
      doSyncWith(
        createDB("dev_a"),
        makeCfg({ encrypt: true, passphrase: "p" }),
        badDecryptTransport,
      ),
    ).rejects.toThrow(t("sync.errInvalidDecrypted"));

    const invalidShapeTransport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: JSON.stringify({ hello: "world" }),
        etag: '"e2"',
      })),
    });
    await expect(
      doSyncWith(createDB("dev_a"), makeCfg(), invalidShapeTransport),
    ).rejects.toThrow(t("sync.errInvalidFormat"));
  });

  it("首次上传遇到 412 冲突时重新下载合并并携带最新 If-Match ETag 重试", async () => {
    const base = createDB("dev_a");
    const local: DB = {
      ...base,
      tasks: [
        createTask("dev_a", {
          id: "t_local",
          listId: DEFAULT_LIST_ID,
          title: "本地修改",
          order: 0,
        }),
      ],
    };
    const remoteV1: DB = {
      ...base,
      deviceId: "dev_b",
      tasks: [
        createTask("dev_b", {
          id: "t_v1",
          listId: DEFAULT_LIST_ID,
          title: "远端 V1",
          order: 1,
        }),
      ],
    };
    const remoteV2: DB = {
      ...base,
      deviceId: "dev_c",
      tasks: [
        ...remoteV1.tasks,
        createTask("dev_c", {
          id: "t_v2",
          listId: DEFAULT_LIST_ID,
          title: "并发插入 V2",
          order: 2,
        }),
      ],
    };

    const webdavDownload = vi
      .fn<SyncTransport["webdavDownload"]>()
      .mockResolvedValueOnce({ body: JSON.stringify(remoteV1), etag: '"v1"' })
      .mockResolvedValueOnce({ body: JSON.stringify(remoteV2), etag: '"v2"' });

    const webdavUpload = vi
      .fn<SyncTransport["webdavUpload"]>()
      .mockResolvedValueOnce({ status: 412, precondition: true })
      .mockResolvedValueOnce({ status: 200, precondition: false });

    const transport = makeTransport({ webdavDownload, webdavUpload });
    const outcome = await doSyncWith(local, makeCfg(), transport);

    expect(webdavDownload).toHaveBeenCalledTimes(2);
    expect(webdavUpload).toHaveBeenCalledTimes(2);
    expect(webdavUpload).toHaveBeenNthCalledWith(
      1,
      expect.any(String),
      "alice",
      "secret",
      expect.any(String),
      '"v1"',
    );
    expect(webdavUpload).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      "alice",
      "secret",
      expect.any(String),
      '"v2"',
    );
    expect(outcome.uploaded).toBe(true);
    expect(outcome.db.tasks.map((task) => task.title).sort()).toEqual([
      "并发插入 V2",
      "本地修改",
      "远端 V1",
    ]);
  });

  it("重试上传仍然 412 冲突时抛出冲突错误", async () => {
    setActiveLocale("en");
    const local = createDB("dev_a");
    local.tasks.push(
      createTask("dev_a", { listId: DEFAULT_LIST_ID, title: "A", order: 0 }),
    );
    const transport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: JSON.stringify(createDB("dev_b")),
        etag: '"v1"',
      })),
      webdavUpload: vi.fn(async () => ({ status: 412, precondition: true })),
    });

    await expect(doSyncWith(local, makeCfg(), transport)).rejects.toThrow(
      t("sync.errConflict"),
    );
  });

  it("preserveRemoteSettings 选项在合并时保留远端最新 settings 与 deviceId", async () => {
    const local = createDB("agent_1");
    local.settings.theme = "light";
    local.tasks.push(
      createTask("agent_1", { listId: DEFAULT_LIST_ID, title: "Agent task", order: 0 }),
    );
    const remote = createDB("desktop_1");
    remote.settings.theme = "dark";
    remote.settings.lastSyncAt = 123456789;

    const transport = makeTransport({
      webdavDownload: vi.fn(async () => ({
        body: JSON.stringify(remote),
        etag: '"v1"',
      })),
    });

    const outcome = await doSyncWith(local, makeCfg(), transport, {
      preserveRemoteSettings: true,
    });
    expect(outcome.db.deviceId).toBe("desktop_1");
    expect(outcome.db.settings.theme).toBe("dark");
    expect(outcome.db.settings.lastSyncAt).toBe(123456789);
  });
});
