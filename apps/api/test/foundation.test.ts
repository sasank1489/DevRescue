import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import request from "supertest";
import { io as connect } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { openDatabase } from "../src/db/database.js";
import type { Database } from "../src/db/database.js";
import { attachSocket } from "../src/socket.js";
import { redact } from "../src/security.js";

const operator = "synthetic-operator-token-for-tests";
const demo = "synthetic-demo-token-for-tests";
const origin = "http://127.0.0.1:3000";
const host = "127.0.0.1:3001";
let folder: string;
let database: Database | undefined;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "devrescue-test-"));
});
afterEach(async () => {
  database?.close();
  database = undefined;
  await rm(folder, { recursive: true, force: true });
});
const config = () =>
  loadConfig({
    NODE_ENV: "test",
    DATABASE_PATH: join(folder, "test.sqlite"),
    OPERATOR_TOKEN: operator,
    DEMO_TOKEN: demo,
    LOG_LEVEL: "silent",
  });
const api = () => request(createApp(config(), () => database));

describe("database", () => {
  it("migrates all tables, seeds once, and persists across reopen", async () => {
    database = await openDatabase(config().DATABASE_PATH);
    expect(
      database.connection
        .prepare(
          "SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
        )
        .get()?.n,
    ).toBe(15);
    expect(database.connection.prepare("PRAGMA journal_mode").get()?.journal_mode).toBe("wal");
    database.connection.exec("UPDATE demo_service SET config_revision=3");
    database.close();
    database = undefined;
    database = await openDatabase(config().DATABASE_PATH);
    expect(database.snapshot()).toMatchObject({ configRevision: 3, scenario: "healthy" });
    expect(
      database.connection.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()?.n,
    ).toBe(1);
  });
  it("rolls back a transaction and enforces foreign keys", async () => {
    database = await openDatabase(config().DATABASE_PATH);
    const live = database;
    expect(() =>
      live.connection.exec(
        "INSERT INTO incidents VALUES ('x','missing',0,'DETECTED',0,1,NULL,NULL,NULL,NULL,NULL)",
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      live.transaction(() => {
        live.connection.exec("UPDATE demo_service SET config_revision=9");
        throw new Error("intentional");
      }),
    ).toThrow("intentional");
    expect(live.snapshot().configRevision).toBe(0);
  });
});

describe("API", () => {
  it("only allows the configured public host on the external API surface", async () => {
    const publicOrigin = "https://192.0.2.42";
    const publicHost = "192.0.2.42";
    const env = {
      NODE_ENV: "production",
      DATABASE_PATH: join(folder, "test.sqlite"),
      OPERATOR_TOKEN: operator,
      DEMO_TOKEN: demo,
      LOG_LEVEL: "silent",
      DEVRESCUE_PUBLIC_ORIGIN: publicOrigin,
    };
    expect(() => loadConfig({ ...env, DEVRESCUE_PUBLIC_ORIGIN: "http://192.0.2.42" })).toThrow();
    const cloud = request(createApp(loadConfig(env), () => database));
    await cloud.get("/api/v1/meta").set("Host", publicHost).expect(401);
    await cloud.get("/api/v1/meta").set("Host", "192.0.2.43").expect(403);
    await cloud
      .get("/api/v1/meta")
      .set({ Host: publicHost, Origin: publicOrigin, Authorization: "Bearer " + operator })
      .expect(200);
    await cloud
      .post("/api/v1/demo/activate")
      .set({ Host: publicHost, Origin: origin, Authorization: "Bearer " + operator })
      .expect(403);
    await cloud
      .post("/api/v1/demo/activate")
      .set({ Host: publicHost, Authorization: "Bearer " + operator })
      .expect(403);
    await cloud
      .get("/internal/v1/runtime")
      .set({ Host: publicHost, Authorization: "Bearer " + demo })
      .expect(403);
    await cloud
      .get("/internal/v1/runtime")
      .set({ Host: host, Authorization: "Bearer " + demo })
      .expect(503);
  });
  it("reports liveness and fails readiness before initialization", async () => {
    const live = await api().get("/api/v1/health/live").set("Host", host).expect(200);
    expect(live.body.requestId).toBe(live.headers["x-request-id"]);
    await api().get("/api/v1/health/ready").set("Host", host).expect(503);
  });
  it("checks actual storage for readiness", async () => {
    database = await openDatabase(config().DATABASE_PATH);
    await api().get("/api/v1/health/ready").set("Host", host).expect(200);
    database.connection.exec("DELETE FROM demo_service");
    await api().get("/api/v1/health/ready").set("Host", host).expect(503);
  });
  it("enforces operator token, host, and allowed origin", async () => {
    await api().get("/api/v1/meta").set("Host", host).expect(401);
    await api().get("/api/v1/meta").set("Host", "foreign.test").expect(403);
    await api()
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", "http://foreign.test")
      .expect(403);
    const res = await api()
      .get("/api/v1/meta")
      .set("Host", host)
      .set("Origin", origin)
      .auth(operator, { type: "bearer" })
      .expect(200);
    expect(res.headers["access-control-allow-origin"]).toBe(origin);
    await api()
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .auth(operator, { type: "bearer" })
      .expect(415);
  });
  it("requires the dedicated credential and rejects browser/target inputs", async () => {
    database = await openDatabase(config().DATABASE_PATH);
    await api()
      .get("/internal/v1/runtime")
      .set("Host", host)
      .auth(operator, { type: "bearer" })
      .expect(401);
    await api()
      .get("/internal/v1/runtime")
      .set("Host", host)
      .set("Origin", origin)
      .auth(demo, { type: "bearer" })
      .expect(403);
    await api()
      .get("/internal/v1/runtime?id=x")
      .set("Host", host)
      .auth(demo, { type: "bearer" })
      .expect(400);
    const res = await api()
      .get("/internal/v1/runtime")
      .set("Host", host)
      .auth(demo, { type: "bearer" })
      .expect(200);
    expect(res.body).toMatchObject({ epoch: 0, configRevision: 0 });
  });
  it("returns safe parser errors and enforces the body cap", async () => {
    await api()
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .type("json")
      .send("{secret-canary")
      .expect(401);
    const res = await api()
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .auth(operator, { type: "bearer" })
      .type("json")
      .send("{secret-canary")
      .expect(400);
    expect(res.text).not.toContain("secret-canary");
    await api()
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .auth(operator, { type: "bearer" })
      .send({ value: "x".repeat(17000) })
      .expect(413);
    await api()
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .auth(operator, { type: "bearer" })
      .set("Content-Encoding", "gzip")
      .send({ epoch: 0 })
      .expect(415);
  });
  it("removes configured, GitHub-shaped and PEM credential text", () => {
    const github = "github_pat_" + "x".repeat(30);
    const pem = [
      "-----BEGIN " + "PRIVATE KEY-----",
      "synthetic-key-body",
      "-----END " + "PRIVATE KEY-----",
    ].join("\n");
    expect(redact(operator + " | " + github + " | " + pem, [operator])).toBe(
      "[REDACTED] | [REDACTED] | [REDACTED]",
    );
  });
  it("redacts an unexpected error in the centralized error handler", async () => {
    const app = createApp(config(), () => {
      throw new Error("secret-canary");
    });
    const res = await request(app).get("/api/v1/health/ready").set("Host", host).expect(500);
    expect(res.body.error.code).toBe("INTERNAL_ERROR");
    expect(res.text).not.toContain("secret-canary");
  });
  it.each([false, true])(
    "authenticates Socket.IO and sends only the ready event (cloud=%s)",
    async (cloud) => {
      const server = createServer();
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Socket test listener unavailable");
      const publicOrigin = "https://192.0.2.42";
      const io = attachSocket(
        server,
        {
          ...config(),
          API_PORT: address.port,
          ...(cloud ? { DEVRESCUE_PUBLIC_ORIGIN: publicOrigin, WEB_ORIGIN: publicOrigin } : {}),
        },
        () => true,
      );
      const url = "http://127.0.0.1:" + address.port;
      const headers = cloud ? { Host: "192.0.2.42", Origin: publicOrigin } : { Origin: origin };
      const transports = cloud ? ["websocket"] : undefined;
      const valid = connect(url, {
        auth: { token: operator },
        extraHeaders: headers,
        transports,
        reconnection: false,
        autoConnect: false,
      });
      const wrong = connect(url, {
        auth: { token: demo },
        extraHeaders: headers,
        transports,
        reconnection: false,
        autoConnect: false,
      });
      const foreign = connect(url, {
        auth: { token: operator },
        extraHeaders: { ...headers, Origin: "http://other.test" },
        transports: ["websocket"],
        reconnection: false,
        autoConnect: false,
      });
      try {
        const ready = new Promise((resolve) => valid.once("sync.ready", resolve));
        const denied = new Promise((resolve) => wrong.once("connect_error", resolve));
        const blocked = new Promise((resolve) => foreign.once("connect_error", resolve));
        valid.connect();
        wrong.connect();
        foreign.connect();
        await expect(ready).resolves.toEqual({ protocolVersion: 1 });
        await expect(denied).resolves.toMatchObject({ message: "Authentication required" });
        await expect(blocked).resolves.toBeInstanceOf(Error);
      } finally {
        valid.close();
        wrong.close();
        foreign.close();
        await io.close();
      }
    },
  );
});
