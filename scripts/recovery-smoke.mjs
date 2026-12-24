import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";

const docker = process.argv.includes("--docker");
const releaseSample = process.argv.includes("--release-sample");
const liveDiagnosis = process.argv.includes("--live-gemini");
if (releaseSample && !docker) throw new Error("The release sample requires --docker");
if (liveDiagnosis && releaseSample) throw new Error("The live smoke allows one diagnosis only");
const liveRoutes = liveDiagnosis
  ? JSON.parse(process.env.AI_LIVE_ROUTES ?? "[]").filter((route) => route.provider === "gemini")
  : [];
if (liveDiagnosis && (liveRoutes.length !== 1 || !process.env.GEMINI_API_KEY))
  throw new Error("The live smoke needs one approved Gemini route and its key");
const image = process.env.DEVRESCUE_SANDBOX_IMAGE_ID;
if (docker && !/^sha256:[a-f0-9]{64}$/.test(image ?? ""))
  throw new Error("Set the approved local image ID for actual Docker verification");
const { io } = createRequire(new URL("../apps/api/package.json", import.meta.url))(
  "socket.io-client",
);
const directory = await mkdtemp(join(tmpdir(), "devrescue-recovery-smoke-"));
const operator = "synthetic-recovery-smoke-operator";
const demo = "synthetic-recovery-smoke-demo";
const origin = "http://127.0.0.1:3000";
const base = "http://127.0.0.1:43911";
const children = [];
let stream;
async function start(file, liveFault = false) {
  const env = {
    ...process.env,
    NODE_ENV: "test",
    API_HOST: "127.0.0.1",
    DEMO_HOST: "127.0.0.1",
    WEB_ORIGIN: origin,
    API_PORT: "43911",
    DEMO_PORT: "43912",
    DATABASE_PATH: file,
    OPERATOR_TOKEN: operator,
    DEMO_TOKEN: demo,
    AI_LIVE_ENABLED: String(liveDiagnosis),
    AI_DIAGNOSIS_LIVE_APPROVED: String(liveDiagnosis),
    AI_LIVE_ROUTES: JSON.stringify(liveRoutes),
    LOG_LEVEL: "silent",
    PROBE_INTERVAL_MS: releaseSample ? "2000" : "650",
    PROBE_DEADLINE_MS: "1500",
  };
  if (!liveDiagnosis) delete env.GEMINI_API_KEY;
  delete env.GROQ_API_KEY;
  delete env.OPENROUTER_API_KEY;
  delete env.DEVRESCUE_SANDBOX_IMAGE_ID;
  delete env.DEVRESCUE_TEST_LIVE_FAILURE;
  if (docker) env.DEVRESCUE_SANDBOX_IMAGE_ID = image;
  if (liveFault) env.DEVRESCUE_TEST_LIVE_FAILURE = "candidate-regression";
  for (const entry of ["apps/api/dist/main.js", "apps/demo/dist/main.js"]) {
    const child = fork(entry, [], { env });
    children.push(child);
    const exited = new Promise((_, reject) =>
      child.once("exit", (code) => reject(new Error("Early child exit " + code))),
    );
    const [message] = await Promise.race([
      once(child, "message", { signal: AbortSignal.timeout(25_000) }),
      exited,
    ]);
    assert.equal(message, "ready");
  }
  stream = io(base, {
    auth: { token: operator },
    extraHeaders: { Origin: origin },
    reconnection: false,
    autoConnect: false,
  });
  const ready = once(stream, "sync.ready", { signal: AbortSignal.timeout(5000) });
  stream.connect();
  assert.deepEqual((await ready)[0], { protocolVersion: 1 });
  await wait(
    "healthy sample",
    async () => (await get("/monitoring/status")).latest?.payload.outcome === "healthy",
  );
}
async function stop() {
  stream?.close();
  stream = undefined;
  const errors = [];
  while (children.length) {
    const child = children.pop();
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const exited = once(child, "exit", { signal: AbortSignal.timeout(20_000) });
    try {
      if (child.connected) child.send("shutdown");
      const [code] = await exited;
      assert.equal(code, 0);
    } catch (error) {
      if (child.exitCode === null && child.signalCode === null) {
        const killed = once(child, "exit");
        child.kill();
        await killed;
      }
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Smoke shutdown failed");
}
async function call(path, method, body, expected, key) {
  const reply = await fetch(base + "/api/v1" + path, {
    method,
    headers: {
      Authorization: "Bearer " + operator,
      ...(body
        ? {
            Origin: origin,
            "Content-Type": "application/json",
            "Idempotency-Key": key ?? randomUUID(),
          }
        : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6000),
  });
  const parsed = await reply.json();
  assert.equal(reply.status, expected, JSON.stringify(parsed.error));
  return parsed.data;
}
const get = (path) => call(path, "GET", null, 200);
const post = (path, body, status = 202, key) => call(path, "POST", body, status, key);
async function runtime() {
  const response = await fetch(base + "/internal/v1/runtime", {
    headers: { Authorization: "Bearer " + demo },
    signal: AbortSignal.timeout(6000),
  });
  assert.equal(response.status, 200);
  return response.json();
}
async function wait(label, read, ms = 15_000) {
  const stop = performance.now() + ms;
  do {
    const result = await read();
    if (result) return result;
    await delay(200);
  } while (performance.now() < stop);
  throw new Error("Timed out waiting for " + label);
}
async function scenario(scenarioId, rollback = false) {
  const before = await get("/demo");
  const startedAt = performance.now();
  const activationClock = Date.now();
  const activated = await post(
    "/demo/activate",
    { scenario: scenarioId, epoch: before.epoch },
    200,
  );
  const detected = await wait("detected " + scenarioId, async () =>
    (await get("/incidents")).items.find(
      (i) => i.state === "DETECTED" && i.fixtureEpoch === activated.epoch,
    ),
  );
  const path = "/incidents/" + detected.id;
  const detectionMs = Math.round(performance.now() - startedAt);
  const durableDetectionMs = Date.parse(detected.openedAt) - activationClock;
  assert(durableDetectionMs >= 0);
  const activatedRuntime = await runtime();
  assert.equal(activatedRuntime.configRevision, activated.configRevision);
  const faultCode = scenarioId === "SCN-02" ? "READINESS_MISCONFIGURED" : "REQUEST_TIMEOUT";
  await wait("correlated incident probes and logs", async () => {
    const { items } = await get(path + "/evidence?limit=100");
    const probes = items.filter(
      (sample) => sample.kind === "probe" && sample.revision === activated.configRevision,
    );
    const qualifying = probes.filter((probe) =>
      probe.payload.legs.some((leg) => leg.code === faultCode),
    );
    return (
      qualifying.length >= 3 &&
      items.some(
        (sample) =>
          sample.kind === "log" &&
          sample.revision === activated.configRevision &&
          qualifying.some((probe) => probe.correlationId === sample.correlationId),
      )
    );
  });
  const view = async () => (await get(path)).incident;
  const inState = (...states) =>
    wait(
      states.join("/"),
      async () => {
        const item = await view();
        return states.includes(item.state) ? item : undefined;
      },
      80_000,
    );
  const diagnosis = await post(path + "/analyses", {
    mode: liveDiagnosis ? "live" : "fixture",
    version: detected.version,
  });
  assert.equal(diagnosis.state, "DIAGNOSING");
  const proposed = await inState("PROPOSED", "AI_UNAVAILABLE");
  assert.equal(proposed.state, "PROPOSED");
  assert.equal(proposed.latestAnalysis.provenance.mode, liveDiagnosis ? "live" : "fixture");
  if (liveDiagnosis) {
    assert.equal(proposed.latestAnalysis.provenance.provider, "gemini");
    console.log(
      JSON.stringify({ diagnosis: proposed.latestAnalysis.provenance, typedProposal: true }),
    );
  }
  assert.equal(proposed.proposal.expectedRevision, activated.configRevision);
  assert.equal(
    proposed.proposal.after,
    scenarioId === "SCN-01" ? 750 : scenarioId === "SCN-02" ? "accepting" : 200,
  );
  const validate = path + "/proposals/" + proposed.proposal.id + "/validations";
  if (!docker) {
    await post(validate, { version: proposed.version }, 503);
    assert.equal((await get("/demo")).configRevision, activated.configRevision);
    await post("/demo/reset", { epoch: activated.epoch }, 200);
    console.log(
      scenarioId + ": fixture diagnosis and bound proposal verified; Docker admission disabled.",
    );
    return path;
  }
  const validationStart = performance.now();
  const admitted = await post(validate, { version: proposed.version });
  const early = {
    decision: "approve",
    proposalId: proposed.proposal.id,
    manifestDigest: "0".repeat(64),
    targetRevision: activated.configRevision,
    version: admitted.version,
  };
  const decisionPath = path + "/validations/" + admitted.operationId + "/decision";
  await post(decisionPath, early, 409);
  const checked = await inState("AWAITING_APPROVAL", "VALIDATION_FAILED");
  const validationMs = Math.round(performance.now() - validationStart);
  const { validation } = checked;
  const validationSummary = JSON.stringify(validation.outcomes);
  assert.equal(validation.cleanup, "clean", validationSummary);
  assert.equal(validation.outcomes.engine, "docker", validationSummary);
  assert.equal(validation.outcomes.exitCode, 0, validationSummary);
  assert.equal(validation.outcomes.report.baseline.code, faultCode);
  assert.deepEqual(validation.outcomes.limits, {
    memoryBytes: 536870912,
    nanoCpus: 1000000000,
    pids: 64,
  });
  assert.equal((await get("/demo")).configRevision, activated.configRevision);
  const approval = {
    ...early,
    version: checked.version,
    manifestDigest: validation.manifestDigest,
  };
  let live;
  if (scenarioId === "SCN-03") {
    assert.equal(checked.state, "VALIDATION_FAILED");
    assert.equal(validation.outcomes.reason, "candidate_failed");
    await post(decisionPath, approval, 409);
    assert.equal((await view()).recovery, null);
    assert.deepEqual(await runtime(), activatedRuntime);
    live = { approvalRejected: true, unchangedRevision: activated.configRevision };
  } else {
    assert.equal(checked.state, "AWAITING_APPROVAL");
    assert.equal(validation.outcomes.report.candidate.code, "OK");
    assert.equal(validation.outcomes.report.regression.code, "OK");
    const key = randomUUID();
    const approvalStart = performance.now();
    const [accepted, replay] = await Promise.all([
      post(decisionPath, approval, 202, key),
      post(decisionPath, approval, 202, key),
    ]);
    assert.deepEqual(replay, accepted);
    const final = await inState(
      rollback ? "ROLLBACK_COMPLETE" : "RECOVERED",
      "RECONCILIATION_REQUIRED",
    );
    assert.equal(final.state, rollback ? "ROLLBACK_COMPLETE" : "RECOVERED");
    assert.equal(final.recovery.appliedRevision, activated.configRevision + 1);
    const evidence = (await get(path + "/evidence?limit=100")).items;
    assert(
      evidence.some(
        (sample) => sample.kind === "probe" && sample.revision === activated.configRevision + 1,
      ),
    );
    if (rollback) {
      assert.equal(final.recovery.rollback.restoredRevision, activated.configRevision + 2);
      assert.equal(final.recovery.rollback.configOutcome, "restored");
      assert.equal(final.recovery.rollback.healthOutcome, "unhealthy");
      const restored = await runtime();
      assert.equal(restored.configRevision, activated.configRevision + 2);
      assert.deepEqual(restored.config, activatedRuntime.config);
      assert(
        evidence.some(
          (sample) =>
            sample.kind === "probe" &&
            sample.payload.legs.some((leg) => leg.code === "LIVE_REGRESSION"),
        ),
      );
      live = {
        state: final.state,
        appliedRevision: final.recovery.appliedRevision,
        restoredRevision: final.recovery.rollback.restoredRevision,
        configuration: final.recovery.rollback.configOutcome,
        health: final.recovery.rollback.healthOutcome,
        elapsedFromApprovalMs: Math.round(performance.now() - approvalStart),
      };
    } else {
      assert.equal(final.recovery.result.streak, 3);
      assert.equal(final.recovery.result.health, "healthy");
      live = {
        state: final.state,
        appliedRevision: final.recovery.appliedRevision,
        healthySamples: final.recovery.result.streak,
        elapsedFromApprovalMs: Math.round(performance.now() - approvalStart),
      };
    }
  }
  await post("/demo/reset", { epoch: activated.epoch }, 200);
  console.log(
    JSON.stringify({
      scenario: scenarioId,
      detectionMs,
      durableDetectionMs,
      validationMs,
      liveOnlyFailure: rollback,
      validation: validation.status,
      report: validation.outcomes.report,
      exitCode: validation.outcomes.exitCode,
      limits: validation.outcomes.limits,
      cleanup: validation.cleanup,
      live,
    }),
  );
  return path;
}
function audit(file, types) {
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    for (const type of types)
      assert(reopened.prepare("SELECT 1 FROM audit_events WHERE type=?").get(type), type);
    assert.equal(
      reopened
        .prepare("SELECT count(*) AS count FROM provider_usage WHERE route_id NOT LIKE 'fixture-%'")
        .get().count,
      liveDiagnosis ? 1 : 0,
    );
    if (liveDiagnosis) {
      console.log(
        JSON.stringify(
          reopened
            .prepare(
              "SELECT outcome,reported_input_tokens AS inputTokens,reported_output_tokens AS outputTokens,finished_at-started_at AS durationMs FROM provider_usage WHERE route_id NOT LIKE 'fixture-%'",
            )
            .all(),
        ),
      );
    }
    assert.deepEqual(reopened.prepare("PRAGMA foreign_key_check").all(), []);
  } finally {
    reopened.close();
  }
}
try {
  const file = join(directory, "workflow.sqlite");
  await start(file);
  const notices = [];
  stream.on("incident.changed", (event) => notices.push(event));
  const incidentPaths = [];
  const counts = releaseSample ? [10, 10, 5] : [1, 1, 1];
  const scenarios = liveDiagnosis ? ["SCN-02"] : ["SCN-01", "SCN-02", "SCN-03"];
  for (const [index, id] of scenarios.entries()) {
    for (let trial = 1; trial <= counts[index]; trial++) {
      console.log(JSON.stringify({ started: id, trial, total: counts[index] }));
      incidentPaths.push(await scenario(id));
    }
  }
  assert(notices.some((event) => event.kind === "proposal.created" && event.state === "PROPOSED"));
  if (docker)
    assert(
      notices.some((event) => event.kind === "recovery.verified" && event.state === "RECOVERED"),
    );
  const timelinePath = incidentPaths[0] + "/timeline";
  const timeline = await get(timelinePath);
  assert(timeline.items.length > 0);
  const evidencePath = incidentPaths[0] + "/evidence?limit=100";
  const evidence = await get(evidencePath);
  assert(evidence.items.length >= 3);
  const resetRuntime = await runtime();
  const fixtureCheck = { epoch: resetRuntime.epoch, script: ["success", "success"] };
  const initial = await post("/ai/fixture-check", fixtureCheck, 200);
  assert.equal(initial.source.cached, false);
  await stop();
  audit(
    file,
    docker
      ? [
          "proposal.created",
          ...(liveDiagnosis ? [] : ["validation.failed"]),
          "decision.approved",
          "recovery.verified",
        ]
      : ["proposal.created", "incident.closed_by_reset"],
  );
  await start(file);
  assert.deepEqual(await runtime(), resetRuntime);
  const reopenedTimeline = await get(timelinePath);
  assert.deepEqual(reopenedTimeline.items, timeline.items);
  assert.equal(reopenedTimeline.nextAfterSeq, timeline.nextAfterSeq);
  assert(reopenedTimeline.snapshotSeq >= timeline.snapshotSeq);
  assert.deepEqual(await get(evidencePath), evidence);
  const cached = await post("/ai/fixture-check", fixtureCheck, 200);
  assert.deepEqual(cached.source, { ...initial.source, cached: true });
  assert.equal(cached.attempts, 0);
  await stop();
  console.log(
    "API and demo restart preserved runtime revision, incident evidence, timeline and fixture cache.",
  );
  if (docker && !liveDiagnosis) {
    const rollback = join(directory, "rollback.sqlite");
    await start(rollback, true);
    await scenario("SCN-01", true);
    await stop();
    audit(rollback, ["validation.passed", "rollback.restoring", "rollback.completed"]);
  }
  console.log(
    docker ? "Docker-assisted recovery smoke passed." : "Docker-independent recovery smoke passed.",
  );
} finally {
  try {
    await stop();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
