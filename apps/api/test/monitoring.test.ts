import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../src/db/database.js";
import type { Database } from "../src/db/database.js";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { recordSample, ingestLog, latestProbe } from "../src/telemetry.js";
import { runProbe, startMonitor } from "../src/monitoring.js";
import type { ProbeSample } from "@devrescue/contracts";

let db: Database, folder: string, now: number;
const operator = "synthetic-operator-token-for-phase-four";
const demo = "synthetic-demo-token-for-phase-four";
const origin = "http://127.0.0.1:3000";
const host = "127.0.0.1:3001";
const config = () =>
  loadConfig({ OPERATOR_TOKEN: operator, DEMO_TOKEN: demo, LOG_LEVEL: "silent" });
const fail = () =>
  ({
    startedAt: now,
    outcome: "target_failure",
    legs: [
      {
        leg: "request",
        outcome: "target_failure",
        code: "REQUEST_TIMEOUT",
        elapsedMs: 100,
        observedRevision: db.snapshot().configRevision,
      },
    ],
    failures: 0,
    successes: 0,
  }) as const;
function sample(
  outcome: ProbeSample["outcome"] = "target_failure",
  correlation = randomUUID(),
  gap = 2000,
) {
  now += gap;
  const template = fail();
  return recordSample(
    db,
    db.snapshot(),
    { ...template, legs: [{ ...template.legs[0], outcome }], outcome },
    correlation,
    4800,
    now,
  );
}
const count = (table: "incidents" | "evidence") =>
  db.connection
    .prepare(
      table === "incidents"
        ? "SELECT count(*) AS n FROM incidents"
        : "SELECT count(*) AS n FROM evidence",
    )
    .get()?.n;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "devrescue-monitor-test-"));
  db = await openDatabase(join(folder, "monitor.sqlite"));
  now = Date.now();
});
afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

describe("monitoring persistence", () => {
  it("keeps one probe cycle in flight, persists before notification and stops scheduling", async () => {
    const held = Promise.withResolvers<Response>();
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    const healthy = () => Response.json({ ok: true, epoch: 0, configRevision: 0, code: "OK" });
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(() => held.promise)
      .mockImplementation(async () => healthy());
    const observed: unknown[] = [];
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
    vi.stubGlobal("fetch", transport);
    const stop = startMonitor(
      config(),
      db,
      () => {},
      (correlationId) => {
        observed.push(
          latestProbe(db)?.correlation_id === correlationId ? latestProbe(db)?.payload : null,
        );
        if (observed.length === 1) first.resolve();
        if (observed.length === 2) second.resolve();
      },
    );
    try {
      await vi.advanceTimersByTimeAsync(4000);
      expect(transport).toHaveBeenCalledTimes(3);
      expect(count("evidence")).toBe(0);
      held.resolve(healthy());
      await first.promise;
      expect(observed[0]).toEqual(expect.stringContaining('"outcome":"healthy"'));
      transport.mockRejectedValueOnce(new Error("local transport unavailable"));
      await vi.advanceTimersToNextTimerAsync();
      await second.promise;
      expect(observed[1]).toEqual(expect.stringContaining('"outcome":"network"'));
      expect(count("incidents")).toBe(0);
      expect(transport).toHaveBeenCalledTimes(6);
      await stop();
      await vi.advanceTimersByTimeAsync(4000);
      expect(transport).toHaveBeenCalledTimes(6);
    } finally {
      held.resolve(healthy());
      await stop();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it("needs three consecutive qualifying failures and never closes on healthy observations", () => {
    sample("healthy");
    sample();
    sample();
    expect(count("incidents")).toBe(0);
    sample("timeout");
    sample();
    sample();
    expect(count("incidents")).toBe(0);
    sample();
    sample();
    sample("healthy");
    expect(count("incidents")).toBe(1);
    expect(db.connection.prepare("SELECT state,closed_at FROM incidents").get()).toMatchObject({
      state: "DETECTED",
      closed_at: null,
    });
    expect(
      db.connection
        .prepare("SELECT count(*) AS n FROM evidence WHERE incident_id IS NOT NULL")
        .get()?.n,
    ).toBe(5);
  });
  it("reuses durable streak evidence across a timely restart and resets across missed cadence", async () => {
    sample();
    sample();
    sample("target_failure", randomUUID(), 10000);
    expect(count("incidents")).toBe(0);
    sample();
    db.close();
    db = await openDatabase(join(folder, "monitor.sqlite"));
    sample();
    sample();
    expect(count("incidents")).toBe(1);
  });
  it("drops observations if the runtime revision changes before commit", () => {
    const stale = db.snapshot();
    db.connection.prepare("UPDATE demo_service SET config_revision=1").run();
    expect(recordSample(db, stale, { ...fail(), legs: [] }, randomUUID(), 4800, now)).toEqual([]);
    expect(count("evidence")).toBe(0);
  });
  it("correlates bounded redacted logs and deduplicates equal payloads", () => {
    const correlation = randomUUID();
    const log = {
      id: randomUUID(),
      epoch: 0,
      revision: 0,
      correlationId: correlation,
      observedAt: new Date(now).toISOString(),
      code: "REQUEST_TIMEOUT",
      severity: "warn" as const,
      message: "Bearer secret-canary " + demo,
    };
    ingestLog(db, log, [demo], now);
    ingestLog(db, log, [demo], now);
    sample("target_failure", correlation);
    sample();
    sample();
    const row = db.connection.prepare("SELECT * FROM evidence WHERE kind='log'").get();
    expect(row).toMatchObject({
      correlation_id: correlation,
      payload: expect.stringContaining("[REDACTED]"),
      incident_id: expect.any(String),
    });
    expect(row?.payload).not.toContain(demo);
    expect(row?.payload).not.toContain("secret-canary");
    expect(count("evidence")).toBe(4);
    expect(() => ingestLog(db, { ...log, message: "changed" }, [demo], now)).toThrow(
      /already exists/,
    );
  });
  it("distinguishes timeout, wrong revision and target failure", async () => {
    const snapshot = db.snapshot();
    const expired = () => Promise.reject(new Error("socket"));
    expect(
      await runProbe(config(), snapshot, "ready", randomUUID(), AbortSignal.abort(), expired),
    ).toMatchObject({ outcome: "timeout" });
    const unavailable = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { ok: false, epoch: null, configRevision: null, code: "RUNTIME_UNAVAILABLE" },
          { status: 503 },
        ),
      );
    expect(
      await runProbe(
        config(),
        snapshot,
        "ready",
        randomUUID(),
        new AbortController().signal,
        unavailable,
      ),
    ).toMatchObject({ outcome: "engine", code: "RUNTIME_UNAVAILABLE" });
    const mismatch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { ok: false, epoch: 0, configRevision: 3, code: "READINESS_MISCONFIGURED" },
          { status: 503 },
        ),
      );
    expect(
      await runProbe(
        config(),
        snapshot,
        "ready",
        randomUUID(),
        new AbortController().signal,
        mismatch,
      ),
    ).toMatchObject({ outcome: "invalid" });
    const fault = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json(
          { ok: false, epoch: 0, configRevision: 0, code: "REQUEST_TIMEOUT" },
          { status: 503 },
        ),
      );
    expect(
      await runProbe(
        config(),
        snapshot,
        "request",
        randomUUID(),
        new AbortController().signal,
        fault,
      ),
    ).toMatchObject({ outcome: "target_failure" });
  });
});

describe("Phase 4 HTTP", () => {
  it("enforces local authorization, strict fixture mutations, epoch and idempotency", async () => {
    const api = request(createApp(config(), () => db));
    const key = randomUUID();
    const activate = () =>
      api
        .post("/api/v1/demo/activate")
        .set("Host", host)
        .set("Origin", origin)
        .set("Idempotency-Key", key)
        .send({ scenario: "SCN-01", epoch: 0 });
    await activate().expect(401);
    await activate()
      .set("Origin", "http://foreign.test")
      .auth(operator, { type: "bearer" })
      .expect(403);
    const first = await activate().auth(operator, { type: "bearer" }).expect(200);
    const repeat = await activate().auth(operator, { type: "bearer" }).expect(200);
    expect(first.body.data).toEqual(repeat.body.data);
    expect(db.snapshot()).toMatchObject({ configRevision: 1, epoch: 1, scenario: "SCN-01" });
    await api
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .set("Idempotency-Key", key)
      .auth(operator, { type: "bearer" })
      .send({ epoch: 1 })
      .expect(409);
    sample();
    sample();
    sample();
    await api
      .post("/api/v1/demo/reset")
      .set("Host", host)
      .set("Origin", origin)
      .set("Idempotency-Key", randomUUID())
      .auth(operator, { type: "bearer" })
      .send({ epoch: 1 })
      .expect(200);
    expect(db.connection.prepare("SELECT state FROM incidents").get()?.state).toBe(
      "CLOSED_BY_RESET",
    );
    expect(db.snapshot()).toMatchObject({ configRevision: 2, epoch: 2, scenario: "healthy" });
    expect(latestProbe(db)?.revision).toBe(1);
  });
  it("authenticates and validates ingestion, and bounds API responses", async () => {
    const api = request(createApp(config(), () => db));
    const log = () =>
      api.post("/internal/v1/logs").set("Host", host).send({ message: "unknown fields" });
    await log().auth(operator, { type: "bearer" }).expect(401);
    await log().auth(demo, { type: "bearer" }).expect(400);
    sample();
    sample();
    sample();
    const get = (path: string) =>
      api.get(path).set("Host", host).auth(operator, { type: "bearer" });
    await get("/api/v1/incidents?limit=100").expect(400);
    const list = await get("/api/v1/incidents?limit=1").expect(200);
    const incidentId = list.body.data.items[0].id;
    expect(list.body.data.items[0]).toMatchObject({
      detectedRevision: db.snapshot().configRevision,
      evidenceSummary: [{ kind: "probe", count: 3 }],
    });
    const detail = await get("/api/v1/incidents/" + incidentId).expect(200);
    expect(detail.body.data.incident).toMatchObject(list.body.data.items[0]);
    const evidence = await get("/api/v1/incidents/" + incidentId + "/evidence?limit=1").expect(200);
    expect(evidence.body.data.items).toHaveLength(1);
    expect(evidence.body.data.nextCursor).toBeTruthy();
    await get("/api/v1/incidents/" + incidentId + "/timeline").expect(200);
    await get("/api/v1/monitoring/probes?cursor=bad").expect(400);
  });
});
