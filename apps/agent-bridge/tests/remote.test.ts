import { describe, expect, it } from "vitest";
import { readRemote } from "../src/agent";
import { loadConfig } from "../src/config";
import { BridgeError, CONFIG_MISSING_MESSAGE } from "../src/errors";
import { fetchRemote } from "../src/remote";
import { WebdavTransport } from "../src/transport";
import { createFakeTransport, expectCode, expectCodeAsync, seedDb } from "./helpers";

const config = loadConfig({
  TODO_WEBDAV_URL: "https://dav.example.com/remote",
  TODO_WEBDAV_USER: "user",
  TODO_WEBDAV_PASSWORD: "pass",
});

describe("loadConfig", () => {
  it("defaults the agent id", () => {
    expect(config.agentId).toBe("agent:unknown");
    expect(config.encrypt).toBe(false);
    expect(
      loadConfig({
        TODO_WEBDAV_URL: "https://dav.example.com/remote",
        TODO_WEBDAV_USER: "user",
        TODO_WEBDAV_PASSWORD: "pass",
        TODO_AGENT_ID: "agent:claude",
      }).agentId,
    ).toBe("agent:claude");
  });

  it("fails with an actionable message when any credential is missing", () => {
    const error = expectCode(
      () => loadConfig({ TODO_WEBDAV_USER: "user", TODO_WEBDAV_PASSWORD: "pass" }),
      "CONFIG_MISSING",
    );
    expect(error.message).toBe(CONFIG_MISSING_MESSAGE);
    expect(error.message).toContain("AI todo maintenance requires WebDAV sync.");
    expect(error.exitCode).toBe(2);

    expectCode(
      () => loadConfig({ TODO_WEBDAV_URL: "https://dav.example.com" }),
      "CONFIG_MISSING",
    );
    expectCode(
      () =>
        loadConfig({
          TODO_WEBDAV_URL: "not a url",
          TODO_WEBDAV_USER: "user",
          TODO_WEBDAV_PASSWORD: "pass",
        }),
      "CONFIG_MISSING",
    );
  });

  it("does not touch the network when configuration is missing", async () => {
    let calls = 0;
    const transport = new WebdavTransport({
      fetchImpl: async () => {
        calls += 1;
        return new Response("", { status: 200 });
      },
    });
    // Exercise the real integration point: `readRemote` can only run with a
    // config, and building that config throws before any request is possible.
    await expect(
      (async () => {
        const cfg = loadConfig({ TODO_WEBDAV_USER: "user" });
        return readRemote(cfg, transport);
      })(),
    ).rejects.toBeInstanceOf(BridgeError);
    expect(calls).toBe(0);
  });
});

describe("fetchRemote", () => {
  it("returns a normalized document and the ETag", async () => {
    const db = seedDb();
    const transport = createFakeTransport({
      download: { body: JSON.stringify(db), etag: '"etag-1"' },
    });
    const remote = await fetchRemote(config, transport);
    expect(remote.etag).toBe('"etag-1"');
    expect(remote.db.deviceId).toBe(db.deviceId);
    expect(remote.db.lists.map((list) => list.id)).toEqual([
      "list_default",
      "list_work",
    ]);
  });

  it("reports a missing document", async () => {
    await expectCodeAsync(
      () => fetchRemote(config, createFakeTransport({ download: null })),
      "REMOTE_NOT_FOUND",
    );
  });

  it("rejects an empty document", async () => {
    await expectCodeAsync(
      () => fetchRemote(config, createFakeTransport({ download: { body: "   " } })),
      "REMOTE_NOT_FOUND",
    );
  });

  it("rejects a non-JSON (encrypted) body", async () => {
    const error = await expectCodeAsync(
      () =>
        fetchRemote(
          config,
          createFakeTransport({ download: { body: "TUhUMQAAAA==" } }),
        ),
      "ENCRYPTED_OR_INVALID_REMOTE",
    );
    expect(error.message).toContain("not plain JSON");
    expect(error.message.toLowerCase()).toContain("encrypt");
  });

  it("rejects a document with an invalid shape", async () => {
    await expectCodeAsync(
      () =>
        fetchRemote(
          config,
          createFakeTransport({ download: { body: JSON.stringify({ lists: [] }) } }),
        ),
      "REMOTE_INVALID",
    );
  });

  it("propagates authentication failures", async () => {
    await expectCodeAsync(
      () =>
        fetchRemote(
          config,
          new WebdavTransport({
            fetchImpl: async () => new Response("", { status: 401 }),
          }),
        ),
      "AUTH_FAILED",
    );
  });

  it("maps server errors to NETWORK_ERROR", async () => {
    await expectCodeAsync(
      () =>
        fetchRemote(
          config,
          new WebdavTransport({
            fetchImpl: async () => new Response("", { status: 503 }),
          }),
        ),
      "NETWORK_ERROR",
    );
  });

  it("never leaks credentials embedded in the remote URL", async () => {
    const secretConfig = loadConfig({
      TODO_WEBDAV_URL: "https://alice:s3cret@dav.example.com/remote",
      TODO_WEBDAV_USER: "user",
      TODO_WEBDAV_PASSWORD: "pass",
    });
    const error = await expectCodeAsync(
      () =>
        fetchRemote(
          secretConfig,
          new WebdavTransport({
            fetchImpl: async () => new Response("", { status: 401 }),
          }),
        ),
      "AUTH_FAILED",
    );
    expect(error.message).not.toContain("s3cret");
    expect(error.url ?? "").not.toContain("s3cret");
  });

  it("rejects remote documents whose schemaVersion exceeds CURRENT_SCHEMA_VERSION", async () => {
    const futureDoc = {
      schemaVersion: 2,
      deviceId: "dev_future",
      lists: [],
      groups: [],
      tasks: [],
      settings: {},
    };
    await expectCodeAsync(
      () =>
        fetchRemote(
          config,
          new WebdavTransport({
            fetchImpl: async () =>
              new Response(JSON.stringify(futureDoc), { status: 200 }),
          }),
        ),
      "REMOTE_INVALID",
    );
  });
});
