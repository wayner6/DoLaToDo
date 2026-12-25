import { DEFAULT_LIST_ID, type DB } from "@dolatodo/core";
import { describe, expect, it } from "vitest";
import { mutateRemote } from "../src/agent";
import { loadConfig } from "../src/config";
import {
  addStep,
  completeTask,
  createTask,
  deleteStep,
  deleteTask,
  moveTask,
  setMyDay,
  toggleStep,
  updateStep,
  updateTask,
  type MutationOutcome,
} from "../src/mutations";
import { WebdavTransport, type FetchLike } from "../src/transport";
import {
  AGENT_ID,
  LAST_SYNC_AT,
  WORK_LIST_ID,
  expectCodeAsync,
  seedDb,
} from "./helpers";

const config = loadConfig({
  TODO_WEBDAV_URL: "https://dav.example.com/remote",
  TODO_WEBDAV_USER: "user",
  TODO_WEBDAV_PASSWORD: "pass",
});

interface FakeServer {
  fetchImpl: FetchLike;
  puts: Array<{ ifMatch: string | null; body: string }>;
  getGetCount(): number;
}

/**
 * In-memory WebDAV server. `failPuts` rejects the first N PUTs with 412 so the
 * core `doSyncWith` retry/merge path can be exercised without a network.
 */
function createServer(initialDb: DB, options: { failPuts?: number } = {}): FakeServer {
  let current = JSON.stringify(initialDb);
  let etag = '"v1"';
  let failuresLeft = options.failPuts ?? 0;
  let getCount = 0;
  const puts: FakeServer["puts"] = [];

  const fetchImpl: FetchLike = async (_url, init) => {
    const method = init?.method ?? "GET";
    const headers = new Headers(init?.headers);
    if (method === "MKCOL") return new Response(null, { status: 201 });
    if (method === "GET") {
      getCount += 1;
      return new Response(current, { status: 200, headers: { etag } });
    }
    if (method === "PUT") {
      const body = typeof init?.body === "string" ? init.body : "";
      puts.push({ ifMatch: headers.get("if-match"), body });
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return new Response("", { status: 412 });
      }
      current = body;
      etag = `"v${puts.length + 1}"`;
      return new Response("", { status: 201, headers: { etag } });
    }
    return new Response("", { status: 405 });
  };

  return { fetchImpl, puts, getGetCount: () => getCount };
}

describe("WebdavTransport", () => {
  it("downloads with Basic auth and captures the ETag", async () => {
    let authorization: string | null = null;
    const transport = new WebdavTransport({
      fetchImpl: async (_url, init) => {
        authorization = new Headers(init?.headers).get("authorization");
        return new Response("hello", { status: 200, headers: { etag: '"e1"' } });
      },
    });
    const result = await transport.webdavDownload(
      "https://dav.example.com/x.json",
      "user",
      "pass",
    );
    expect(result).toEqual({ body: "hello", etag: '"e1"' });
    expect(authorization).toBe(`Basic ${Buffer.from("user:pass").toString("base64")}`);
  });

  it("returns null for a 404 download", async () => {
    const transport = new WebdavTransport({
      fetchImpl: async () => new Response("", { status: 404 }),
    });
    await expect(
      transport.webdavDownload("https://dav.example.com/x.json", "u", "p"),
    ).resolves.toBeNull();
  });

  it("maps 401 downloads to AUTH_FAILED", async () => {
    const transport = new WebdavTransport({
      fetchImpl: async () => new Response("", { status: 401 }),
    });
    await expectCodeAsync(
      () => transport.webdavDownload("https://dav.example.com/x.json", "u", "p"),
      "AUTH_FAILED",
    );
  });

  it("sends If-Match and maps 412 to precondition", async () => {
    let ifMatch: string | null = null;
    const transport = new WebdavTransport({
      fetchImpl: async (_url, init) => {
        ifMatch = new Headers(init?.headers).get("if-match");
        return new Response("", { status: 412 });
      },
    });
    const result = await transport.webdavUpload(
      "https://dav.example.com/x.json",
      "u",
      "p",
      "{}",
      '"e1"',
    );
    expect(ifMatch).toBe('"e1"');
    expect(result).toEqual({ status: 412, precondition: true, etag: null });
  });

  it("omits If-Match when no ETag is supplied", async () => {
    let ifMatch: string | null = "sentinel";
    const transport = new WebdavTransport({
      fetchImpl: async (_url, init) => {
        ifMatch = new Headers(init?.headers).get("if-match");
        return new Response("", { status: 201 });
      },
    });
    await transport.webdavUpload("https://dav.example.com/x.json", "u", "p", "{}", null);
    expect(ifMatch).toBeNull();
  });

  it("tolerates MKCOL status codes that mean the collection already exists", async () => {
    const transport = new WebdavTransport({
      fetchImpl: async () => new Response("", { status: 405 }),
    });
    await expect(
      transport.webdavMkcol("https://dav.example.com/remote/", "u", "p"),
    ).resolves.toEqual({ status: 405 });
  });

  it("maps timeouts to NETWORK_ERROR without credentials", async () => {
    const transport = new WebdavTransport({
      timeoutMs: 5,
      fetchImpl: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
    });
    const error = await expectCodeAsync(
      () =>
        transport.webdavDownload(
          "https://alice:s3cret@dav.example.com/x.json",
          "u",
          "p",
        ),
      "NETWORK_ERROR",
    );
    expect(error.message).toContain("GET");
    expect(error.message).not.toContain("s3cret");
    expect(error.url ?? "").not.toContain("s3cret");
  });

  it("redacts credentials echoed by the underlying fetch error", async () => {
    const transport = new WebdavTransport({
      fetchImpl: async (input) => {
        throw new Error(`connect ECONNREFUSED for ${input}`);
      },
    });
    const error = await expectCodeAsync(
      () =>
        transport.webdavDownload(
          "https://alice:s3cret@dav.example.com/x.json",
          "u",
          "p",
        ),
      "NETWORK_ERROR",
    );
    expect(error.message).toContain("ECONNREFUSED");
    expect(error.message).not.toContain("s3cret");
  });

  it("maps 403 responses to AUTH_FAILED", async () => {
    const transport = new WebdavTransport({
      fetchImpl: async () => new Response("", { status: 403 }),
    });
    await expectCodeAsync(
      () => transport.webdavDownload("https://dav.example.com/x.json", "u", "p"),
      "AUTH_FAILED",
    );
  });
});

describe("mutateRemote", () => {
  it("retries once on 412, re-merges and uploads the change", async () => {
    const db = seedDb();
    const server = createServer(db, { failPuts: 1 });
    const transport = new WebdavTransport({ fetchImpl: server.fetchImpl });

    const outcome = await mutateRemote(
      config,
      (remoteDb) =>
        createTask(remoteDb, { listId: DEFAULT_LIST_ID, title: "Agent task" }, AGENT_ID),
      { transport },
    );

    expect(outcome.uploaded).toBe(true);
    expect(outcome.summary.action).toBe("task.create");
    expect(server.puts).toHaveLength(2);
    expect(server.puts[0]?.ifMatch).toBe('"v1"');
    expect(server.puts[1]?.ifMatch).toBe('"v1"');
    expect(server.getGetCount()).toBe(3);

    const uploaded = JSON.parse(server.puts[1]?.body ?? "{}") as DB;
    expect(uploaded.tasks.map((task) => task.title)).toEqual(["Agent task"]);
    expect(uploaded.deviceId).toBe(db.deviceId);
    expect(uploaded.settings).toEqual(db.settings);
  });

  it("surfaces CONFLICT when the retry is also rejected", async () => {
    const server = createServer(seedDb(), { failPuts: 2 });
    const transport = new WebdavTransport({ fetchImpl: server.fetchImpl });

    await expectCodeAsync(
      () =>
        mutateRemote(
          config,
          (remoteDb) =>
            createTask(remoteDb, { listId: DEFAULT_LIST_ID, title: "Agent task" }, AGENT_ID),
          { transport },
        ),
      "CONFLICT",
    );
    expect(server.puts).toHaveLength(2);
  });

  it("computes the summary in dry-run mode without uploading", async () => {
    const server = createServer(seedDb());
    const transport = new WebdavTransport({ fetchImpl: server.fetchImpl });

    const outcome = await mutateRemote(
      config,
      (remoteDb) =>
        createTask(remoteDb, { listId: DEFAULT_LIST_ID, title: "Agent task" }, AGENT_ID),
      { transport, dryRun: true },
    );

    expect(outcome.uploaded).toBe(false);
    expect(outcome.syncMessage).toContain("Dry run");
    expect(outcome.result.title).toBe("Agent task");
    expect(server.puts).toHaveLength(0);
    expect(server.getGetCount()).toBe(1);
  });

  it("skips the upload when the mutator changes nothing", async () => {
    const server = createServer(seedDb());
    const transport = new WebdavTransport({ fetchImpl: server.fetchImpl });

    const outcome = await mutateRemote(
      config,
      (remoteDb) => ({
        db: remoteDb,
        result: null,
        summary: { action: "noop", taskIds: [] },
      }),
      { transport },
    );

    expect(outcome.uploaded).toBe(false);
    expect(outcome.syncMessage).toBe("No changes to upload.");
    expect(server.puts).toHaveLength(0);
    expect(server.getGetCount()).toBe(1);
  });

  it("maps authentication failures before any mutation runs", async () => {
    const transport = new WebdavTransport({
      fetchImpl: async () => new Response("", { status: 401 }),
    });
    let mutated = false;

    await expectCodeAsync(
      () =>
        mutateRemote(
          config,
          (remoteDb) => {
            mutated = true;
            return createTask(remoteDb, { listId: DEFAULT_LIST_ID, title: "x" }, AGENT_ID);
          },
          { transport },
        ),
      "AUTH_FAILED",
    );
    expect(mutated).toBe(false);
  });

  it("does not mutate or write when the remote document is not plain JSON", async () => {
    const puts: string[] = [];
    let mutated = false;
    const transport = new WebdavTransport({
      fetchImpl: async (_url, init) => {
        const method = init?.method ?? "GET";
        if (method === "GET") {
          return new Response("TUhUMQAAAA==", {
            status: 200,
            headers: { etag: '"v1"' },
          });
        }
        if (method === "PUT") {
          puts.push("put");
          return new Response("", { status: 201 });
        }
        return new Response(null, { status: 201 });
      },
    });

    await expectCodeAsync(
      () =>
        mutateRemote(
          config,
          (remoteDb) => {
            mutated = true;
            return createTask(remoteDb, { listId: DEFAULT_LIST_ID, title: "x" }, AGENT_ID);
          },
          { transport },
        ),
      "ENCRYPTED_OR_INVALID_REMOTE",
    );
    expect(mutated).toBe(false);
    expect(puts).toHaveLength(0);
  });

  it("does not mutate or write when the remote document is missing", async () => {
    const puts: string[] = [];
    let mutated = false;
    const transport = new WebdavTransport({
      fetchImpl: async (_url, init) => {
        const method = init?.method ?? "GET";
        if (method === "GET") return new Response("", { status: 404 });
        if (method === "PUT") {
          puts.push("put");
          return new Response("", { status: 201 });
        }
        return new Response(null, { status: 201 });
      },
    });

    await expectCodeAsync(
      () =>
        mutateRemote(
          config,
          (remoteDb) => {
            mutated = true;
            return createTask(remoteDb, { listId: DEFAULT_LIST_ID, title: "x" }, AGENT_ID);
          },
          { transport },
        ),
      "REMOTE_NOT_FOUND",
    );
    expect(mutated).toBe(false);
    expect(puts).toHaveLength(0);
  });

  it("preserves settings, deviceId and lastSyncAt across every mutator", async () => {
    const seededTask = createTask(
      seedDb(),
      { listId: DEFAULT_LIST_ID, title: "Seed" },
      AGENT_ID,
    );
    const seededStep = addStep(seededTask.db, seededTask.result.id, "seed step", AGENT_ID);
    const seeded = seededStep.db;
    const taskId = seededTask.result.id;
    const stepId = seededStep.result.id;

    const operations: Array<{ name: string; run: (db: DB) => MutationOutcome<unknown> }> = [
      {
        name: "create",
        run: (db) =>
          createTask(db, { listId: DEFAULT_LIST_ID, title: "New" }, AGENT_ID),
      },
      {
        name: "update",
        run: (db) => updateTask(db, taskId, { title: "Updated" }, AGENT_ID),
      },
      {
        name: "complete",
        run: (db) => completeTask(db, taskId, true, AGENT_ID),
      },
      {
        name: "setMyDay",
        run: (db) => setMyDay(db, taskId, "2026-12-01", AGENT_ID),
      },
      {
        name: "move",
        run: (db) => moveTask(db, taskId, WORK_LIST_ID, AGENT_ID),
      },
      {
        name: "addStep",
        run: (db) => addStep(db, taskId, "next", AGENT_ID),
      },
      {
        name: "updateStep",
        run: (db) => updateStep(db, taskId, stepId, { completed: true }, AGENT_ID),
      },
      {
        name: "toggleStep",
        run: (db) => toggleStep(db, taskId, stepId, AGENT_ID),
      },
      {
        name: "deleteStep",
        run: (db) => deleteStep(db, taskId, stepId, AGENT_ID),
      },
      {
        name: "delete",
        run: (db) => deleteTask(db, taskId, AGENT_ID),
      },
    ];

    for (const operation of operations) {
      const server = createServer(seeded);
      const transport = new WebdavTransport({ fetchImpl: server.fetchImpl });
      const outcome = await mutateRemote(config, operation.run, { transport });

      expect(outcome.uploaded, operation.name).toBe(true);
      const uploaded = JSON.parse(
        server.puts[server.puts.length - 1]?.body ?? "{}",
      ) as DB;
      expect(uploaded.deviceId, operation.name).toBe(seeded.deviceId);
      expect(uploaded.settings, operation.name).toEqual(seeded.settings);
      expect(uploaded.settings.lastSyncAt, operation.name).toBe(LAST_SYNC_AT);
      expect(outcome.db.settings, operation.name).toEqual(seeded.settings);
    }
  });
});
