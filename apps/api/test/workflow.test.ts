import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProbeSample, ValidationManifest } from "@devrescue/contracts";
import { DEMO_ID } from "@devrescue/contracts";
import { openDatabase } from "../src/db/database.js";
import type { Database } from "../src/db/database.js";
import { Gateway } from "../src/ai/gateway.js";
import { fixtureAdapters } from "../src/ai/providers.js";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { recordSample } from "../src/telemetry.js";
import { simulation } from "../src/simulation.js";
import { snapshotEvidence, validateDiagnosis } from "../src/recovery/domain.js";
import { Workflow } from "../src/recovery/workflow.js";
import { digest } from "../src/recovery/sandbox.js";
import type { Sandbox, SandboxResult } from "../src/recovery/sandbox.js";
import { probeFixture } from "../../demo/src/fixture.js";
import type { Change } from "../src/events.js";

const image = "sha256:" + "a".repeat(64);
const operator = "synthetic-operator-test-token";
const demo = "synthetic-demo-workflow-token";
const origin = "http://127.0.0.1:3000";
let db: Database, folder: string, clock: number, work: Workflow, events: Change[];
const inside = async (input: ValidationManifest): Promise<SandboxResult> => {
  const leg = input.fault === "readiness" ? "ready" : "request";
  const check = async (
    config: ValidationManifest["before"],
    path: "ready" | "request" | "regression",
  ) => ({
    code: await probeFixture(
      { scenario: input.scenario, config, epoch: input.epoch, configRevision: input.revision },
      path,
    ),
    elapsedMs: 1,
  });
  return {
    engine: "mock",
    status: "complete",
    cleanup: "clean",
    exitCode: 0,
    report: {
      jobId: input.jobId,
      manifestDigest: digest(JSON.stringify(input)),
      baseline: await check(input.before, leg),
      candidate: await check(input.after, leg),
      regression: await check(input.after, "regression"),
    },
  };
};
const sandbox: Sandbox = { image, run: inside, cleanup: async () => true };
const configure = (runner: Sandbox = sandbox, now = () => clock) =>
  new Workflow(
    db,
    new Gateway(db, fixtureAdapters(), (event) => events.push(event)),
    runner,
    (event) => events.push(event),
    { now, elapsed: () => clock, secrets: [operator, demo], verificationMs: 80 },
  );
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "devrescue-phase5-"));
  db = await openDatabase(join(folder, "workflow.sqlite"));
  clock = Date.now();
  events = [];
  work = configure();
});
afterEach(async () => {
  await work.close();
  db.close();
  await rm(folder, { recursive: true, force: true });
});

function sample(
  code: "OK" | "REQUEST_TIMEOUT" | "READINESS_MISCONFIGURED" | "LIVE_REGRESSION",
  revision?: number,
) {
  clock += 5;
  const snapshot = db.snapshot(),
    current = revision ?? snapshot.configRevision;
  const correlation = randomUUID();
  const legs: ProbeSample["legs"] = (["request", "ready", "regression"] as const).map((leg) => {
    const family =
      code === "REQUEST_TIMEOUT"
        ? "request"
        : code === "READINESS_MISCONFIGURED"
          ? "ready"
          : "regression";
    const fail = code !== "OK" && leg === family;
    return {
      leg,
      outcome: fail ? "target_failure" : "healthy",
      code: fail ? code : "OK",
      elapsedMs: 5,
      observedRevision: current,
    };
  });
  recordSample(
    db,
    snapshot,
    {
      startedAt: clock,
      legs,
      outcome: code === "OK" ? "healthy" : "target_failure",
      failures: 0,
      successes: 0,
    },
    correlation,
    5000,
    clock,
  );
  work.observe(correlation);
}
const row = (id: string) => db.connection.prepare("SELECT * FROM incidents WHERE id=?").get(id)!;
const ver = (id: string) => Number(row(id).state_version);
const state = (id: string) => row(id).state;
const wait = async (check: () => boolean, ms = 900) => {
  const deadline = Date.now() + ms;
  while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 10));
  expect(check()).toBe(true);
};
function detect(scenario: "SCN-01" | "SCN-02" | "SCN-03" = "SCN-01") {
  simulation(db, { scenario, epoch: db.snapshot().epoch }, randomUUID());
  for (let i = 0; i < 3; i++)
    sample(scenario === "SCN-02" ? "READINESS_MISCONFIGURED" : "REQUEST_TIMEOUT");
  return String(
    db.connection.prepare("SELECT id FROM incidents WHERE closed_at IS NULL").get()!.id,
  );
}
async function diagnosed(scenario: "SCN-01" | "SCN-02" | "SCN-03" = "SCN-01") {
  const id = detect(scenario);
  work.diagnose(id, { mode: "fixture", version: ver(id) }, randomUUID(), "analyses/" + id);
  await work.idle();
  expect(state(id)).toBe("PROPOSED");
  return id;
}
async function validate(id: string) {
  const candidate = work.detail(id).proposal!;
  work.validate(id, candidate.id, { version: ver(id) }, randomUUID(), "validations/" + id);
  await work.idle();
  return work.detail(id).validation!;
}
function decide(id: string, decision: "approve" | "reject" = "approve", key = randomUUID()) {
  const detail = work.detail(id);
  const input = {
    decision,
    version: ver(id),
    proposalId: detail.proposal!.id,
    manifestDigest: String(detail.validation!.manifestDigest),
    targetRevision: detail.proposal!.expectedRevision,
  };
  const path = "decisions/" + id;
  const result = work.decide(id, String(detail.validation!.id), input, key, path);
  return { result, path, input, key, validation: String(detail.validation!.id) };
}

describe("fixture diagnosis and guarded recovery", () => {
  it.each(["SCN-01", "SCN-02"] as const)(
    "completes %s with a mocked sandbox and exact live revision checks",
    async (scenario) => {
      const id = await diagnosed(scenario);
      const diagnosis = work.detail(id).latestAnalysis!;
      expect(diagnosis.provenance).toMatchObject({ mode: "fixture", provider: "fixture-a" });
      const offer = work.detail(id).proposal!;
      expect(offer.field).toBe(scenario === "SCN-02" ? "readinessMode" : "requestTimeoutMs");
      const validation = await validate(id);
      expect(validation).toMatchObject({
        status: "passed",
        cleanup: "clean",
        outcomes: { engine: "mock", reason: null },
      });
      expect(db.snapshot().configRevision).toBe(offer.expectedRevision);
      const approval = decide(id);
      expect(
        work.decide(id, approval.validation, approval.input, approval.key, approval.path),
      ).toEqual(approval.result);
      expect(() =>
        work.decide(id, approval.validation, approval.input, randomUUID(), approval.path),
      ).toThrow();
      await work.idle();
      expect(state(id)).toBe("VERIFYING_LIVE");
      expect(db.snapshot().configRevision).toBe(offer.expectedRevision + 1);
      sample("OK", offer.expectedRevision);
      sample("OK");
      sample("OK");
      expect(state(id)).toBe("VERIFYING_LIVE");
      sample("OK");
      expect(state(id)).toBe("RECOVERED");
      expect(work.detail(id).recovery?.result).toMatchObject({ streak: 3, health: "healthy" });
      expect(db.connection.prepare("SELECT count(*) AS n FROM recovery_attempts").get()?.n).toBe(1);
      expect(db.connection.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(
        events.some((event) => event.kind === "decision.approved" && event.state === "APPROVED"),
      ).toBe(true);
      expect(
        events.some((event) => event.kind === "recovery.verified" && event.state === "RECOVERED"),
      ).toBe(true);
    },
  );
  it("rejects SCN-03 at candidate validation and keeps live values unchanged", async () => {
    const id = await diagnosed("SCN-03");
    const snapshot = db.snapshot();
    expect(work.detail(id).proposal!.after).toBe(200);
    expect(await validate(id)).toMatchObject({
      status: "failed",
      outcomes: { reason: "candidate_failed", report: { baseline: { code: "REQUEST_TIMEOUT" } } },
    });
    expect(() => decide(id)).toThrow(/not awaiting/);
    expect(db.snapshot()).toEqual(snapshot);
  });
  it("scopes evidence, strips untrusted log text and rejects unrelated citations and actions", async () => {
    const id = detect();
    const runtime = db.snapshot();
    const log = JSON.stringify({ code: "REQUEST_TIMEOUT", message: "private-canary" });
    db.connection
      .prepare(
        "INSERT INTO evidence (id,service_id,incident_id,kind,epoch,revision,observed_at,correlation_id,payload,byte_count) VALUES (?,?,?,'log',?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        DEMO_ID,
        id,
        runtime.epoch,
        runtime.configRevision,
        clock,
        randomUUID(),
        log,
        Buffer.byteLength(log),
      );
    const { incident } = await import("../src/recovery/domain.js");
    const projection = snapshotEvidence(db, incident(db, id), "fixture", randomUUID());
    expect(projection.evidence.some((item) => item.kind === "log")).toBe(true);
    expect(JSON.stringify(projection)).not.toContain("private-canary");
    const fixture = await fixtureAdapters()[0]!
      .prepare(projection, ["success", "success"])
      .execute(new AbortController().signal);
    if (!fixture.ok) throw new Error("Expected fixture");
    const legitimate = validateDiagnosis(projection, fixture.payload, [operator]);
    expect(legitimate).toBeDefined();
    expect(
      validateDiagnosis(projection, { ...legitimate, evidenceIds: [randomUUID()] }, []),
    ).toBeUndefined();
    expect(
      validateDiagnosis(
        projection,
        { ...legitimate, change: { field: "requestTimeoutMs", value: 5000 } },
        [],
      ),
    ).toBeUndefined();
    expect(
      validateDiagnosis(
        projection,
        { ...legitimate, change: { field: "script", value: "exec" } },
        [],
      ),
    ).toBeUndefined();
  });
  it("persists operator rejection without creating a recovery", async () => {
    const id = await diagnosed();
    await validate(id);
    const before = db.snapshot();
    expect(decide(id, "reject").result.status).toBe(200);
    expect(state(id)).toBe("REJECTED");
    expect(db.snapshot()).toEqual(before);
    expect(work.detail(id).recovery).toBeNull();
    expect(() => decide(id)).toThrow();
  });
  it("blocks a stale revision before operator approval or recovery", async () => {
    const id = await diagnosed();
    await validate(id);
    db.connection.exec("UPDATE demo_service SET config_revision=config_revision+1");
    expect(() => decide(id)).toThrow(/no longer bound/);
    expect(db.connection.prepare("SELECT count(*) AS n FROM decisions").get()?.n).toBe(0);
  });
  it("uses the approved REST payloads and protects mutations with token and origin", async () => {
    const id = detect(),
      path = "/api/v1/incidents/" + id + "/analyses";
    const app = request(
      createApp(
        loadConfig({ OPERATOR_TOKEN: operator, DEMO_TOKEN: demo, LOG_LEVEL: "silent" }),
        () => db,
        (event) => events.push(event),
        undefined,
        () => work,
      ),
    );
    const mutate = (key: string) =>
      app
        .post(path)
        .set("Host", "127.0.0.1:3001")
        .set("Origin", origin)
        .set("Idempotency-Key", key)
        .send({ mode: "fixture", version: 0 });
    await mutate(randomUUID()).expect(401);
    await mutate(randomUUID())
      .set("Origin", "http://invalid.test")
      .auth(operator, { type: "bearer" })
      .expect(403);
    const key = randomUUID();
    const first = await mutate(key).auth(operator, { type: "bearer" }).expect(202);
    await work.idle();
    const repeat = await mutate(key).auth(operator, { type: "bearer" }).expect(202);
    expect(repeat.body.data).toEqual(first.body.data);
    const details = await app
      .get("/api/v1/incidents/" + id)
      .set("Host", "127.0.0.1:3001")
      .auth(operator, { type: "bearer" })
      .expect(200);
    expect(details.body.data.incident.proposal.source.mode).toBe("fixture");
    expect(
      db.connection.prepare("SELECT result_status FROM idempotency_keys WHERE key=?").get(key)
        ?.result_status,
    ).toBe(202);
  });
});

describe("validation failure and rollback", () => {
  it.each([
    "timeout",
    "failed",
    "invalid_output",
    "baseline_not_reproduced",
    "regression_failed",
    "cleanup_unresolved",
  ] as const)("prevents approval for %s", async (reason) => {
    await work.close();
    work = configure({
      ...sandbox,
      async run(input) {
        const outcome = await inside(input);
        const report = outcome.report as Record<string, unknown>;
        if (reason === "baseline_not_reproduced")
          return { ...outcome, report: { ...report, baseline: { code: "OK", elapsedMs: 5 } } };
        if (reason === "regression_failed")
          return {
            ...outcome,
            report: { ...report, regression: { code: "LIVE_REGRESSION", elapsedMs: 5 } },
          };
        if (reason === "cleanup_unresolved") return { ...outcome, cleanup: "unresolved" };
        if (reason === "invalid_output") return { ...outcome, report: { unexpected: true } };
        return { ...outcome, status: reason, exitCode: reason === "failed" ? 2 : null };
      },
    });
    const id = await diagnosed();
    expect(await validate(id)).toMatchObject({ status: "failed", outcomes: { reason } });
    expect(() => decide(id)).toThrow();
  });
  it("rolls back a controlled live-only failure without claiming a healthy service", async () => {
    const id = await diagnosed();
    await validate(id);
    const before = db.snapshot();
    decide(id);
    await work.idle();
    for (let i = 0; i < 3; i++) sample("LIVE_REGRESSION");
    await wait(() => state(id) === "VERIFYING_ROLLBACK");
    expect(db.snapshot().config).toEqual(before.config);
    expect(db.snapshot().configRevision).toBe(before.configRevision + 2);
    sample("REQUEST_TIMEOUT");
    await wait(() => state(id) === "ROLLBACK_COMPLETE");
    expect(work.detail(id).recovery?.rollback).toMatchObject({
      configOutcome: "restored",
      healthOutcome: "unhealthy",
    });
  });
  it("fences an interrupted apply and restores only after explicit reconciliation", async () => {
    const id = await diagnosed();
    await validate(id);
    const before = db.snapshot();
    const decision = decide(id);
    await work.idle();
    expect(state(id)).toBe("VERIFYING_LIVE");
    await work.close();
    db.close();
    db = await openDatabase(join(folder, "workflow.sqlite"));
    work = configure();
    await work.startup();
    expect(state(id)).toBe("RECONCILIATION_REQUIRED");
    expect(db.snapshot().configRevision).toBe(before.configRevision + 1);
    work.reconcile(
      id,
      decision.result.data.operationId,
      { version: ver(id) },
      randomUUID(),
      "reconcile/" + id,
    );
    await work.idle();
    expect(db.snapshot().config).toEqual(before.config);
    expect(db.snapshot().configRevision).toBe(before.configRevision + 2);
    expect(state(id)).toBe("VERIFYING_ROLLBACK");
  });
  it("reconciles an interrupted rollback without a second configuration write", async () => {
    const id = await diagnosed();
    await validate(id);
    const decision = decide(id);
    await work.idle();
    await wait(() => state(id) === "VERIFYING_ROLLBACK");
    const restored = db.snapshot();
    await work.close();
    db.close();
    db = await openDatabase(join(folder, "workflow.sqlite"));
    work = configure();
    await work.startup();
    expect(state(id)).toBe("RECONCILIATION_REQUIRED");
    work.reconcile(
      id,
      decision.result.data.operationId,
      { version: ver(id) },
      randomUUID(),
      "reconcile/" + id,
    );
    await work.idle();
    expect(db.snapshot()).toEqual(restored);
    expect(work.detail(id).recovery?.rollback?.configOutcome).toBe("restored");
  });
  it("invalidates interrupted analysis and cleans only a persisted validation job", async () => {
    const id = await diagnosed();
    const waiting = vi.fn(async () => true);
    const existing = await validate(id);
    db.connection
      .prepare("UPDATE validations SET status='running',cleanup_status='pending' WHERE id=?")
      .run(String(existing.id));
    db.connection.prepare("UPDATE incidents SET state='VALIDATING' WHERE id=?").run(id);
    await work.close();
    work = configure({ ...sandbox, cleanup: waiting });
    await work.startup();
    expect(waiting).toHaveBeenCalledExactlyOnceWith(existing.id);
    expect(state(id)).toBe("VALIDATION_FAILED");
    db.connection.prepare("UPDATE incidents SET state='DIAGNOSING' WHERE id=?").run(id);
    db.connection.prepare("UPDATE analyses SET outcome='running' WHERE incident_id=?").run(id);
    await work.startup();
    expect(state(id)).toBe("AI_UNAVAILABLE");
  });
});
