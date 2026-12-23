import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { DEMO_ID, LocalImage, ValidationManifest } from "@devrescue/contracts";
import { openDatabase } from "../apps/api/dist/db/database.js";
import {
  createArgs,
  digest,
  DockerSandbox,
  localDocker,
} from "../apps/api/dist/recovery/sandbox.js";

const image = LocalImage.parse(process.env.DEVRESCUE_SANDBOX_IMAGE_ID);
const local = localDocker();
const context = await local(
  ["context", "inspect", "desktop-linux", "--format", "{{.Endpoints.docker.Host}}"],
  AbortSignal.timeout(5000),
);
assert.equal(context.stdout.trim(), "npipe:////./pipe/dockerDesktopLinuxEngine");
const folder = await mkdtemp(join(tmpdir(), "devrescue-edge-"));
const file = join(folder, "edge.sqlite");
const owner = digest(file.toLowerCase()).slice(0, 16);
const incident = randomUUID();
const analysis = randomUUID();
const proposal = randomUUID();
const original = { requestTimeoutMs: 100, readinessMode: "accepting" };
const next = { requestTimeoutMs: 750, readinessMode: "accepting" };
const job = () =>
  ValidationManifest.parse({
    jobId: randomUUID(),
    proposalId: proposal,
    serviceId: DEMO_ID,
    epoch: 1,
    revision: 1,
    fault: "request_timeout",
    scenario: "SCN-01",
    before: original,
    after: next,
    candidateDigest: "b".repeat(64),
    image,
    checkVersion: "checks-v1",
    fixtureVersion: "demo-v1",
  });

function command(args) {
  return local(args, AbortSignal.timeout(12000));
}
async function noJobs() {
  const remainder = await command([
    "container",
    "ls",
    "-a",
    "-q",
    "--filter",
    "label=devrescue.installation=" + owner,
  ]);
  assert.equal(remainder.code, 0);
  assert.equal(remainder.stdout.trim(), "");
}
const controller = new DockerSandbox(image, file);
async function adapterCase(name, command, validate, deadline) {
  const manifest = job();
  const manager = new DockerSandbox(image, file, command, deadline);
  const start = performance.now();
  try {
    const result = await manager.run(manifest, AbortSignal.timeout(30000));
    assert.equal(result.cleanup, "clean");
    validate(result);
    await noJobs();
    console.log(
      JSON.stringify({
        case: name,
        status: result.status,
        containerExitCode: result.exitCode,
        elapsedMs: Math.round(performance.now() - start),
        cleanup: result.cleanup,
      }),
    );
  } finally {
    assert(await controller.cleanup(manifest.jobId), "Unable to verify case cleanup");
  }
}

let backend;
let interrupted;
async function stopBackend() {
  if (!backend || backend.exitCode !== null || backend.signalCode !== null) return;
  const finished = once(backend, "exit", { signal: AbortSignal.timeout(10000) });
  if (backend.connected) backend.send("shutdown");
  else backend.kill();
  try {
    assert.equal((await finished)[0], 0);
  } catch (error) {
    if (backend.exitCode === null && backend.signalCode === null) {
      const killed = once(backend, "exit", { signal: AbortSignal.timeout(3000) });
      backend.kill();
      await killed;
    }
    throw error;
  }
}
try {
  await adapterCase(
    "actual nonzero exit",
    (args, signal, body) => local(args, signal, args[1] === "start" ? "{}" : body),
    (result) => {
      assert.equal(result.status, "failed");
      assert.equal(result.exitCode, 2);
    },
  );
  await adapterCase(
    "actual container with simulated malformed host reply",
    async (args, signal, body) => {
      const reply = await local(args, signal, body);
      if (args[1] !== "start") return reply;
      assert.equal(reply.code, 0);
      return { ...reply, stdout: "{}" };
    },
    (result) => {
      assert.equal(result.status, "invalid_output");
      assert.equal(result.exitCode, 0);
    },
  );

  let observedRunning = false;
  await adapterCase(
    "actual running container stopped at shortened controller deadline",
    async (args, signal, body) => {
      if (args[1] !== "start") return local(args, signal, body);
      const id = args.at(-1);
      const launched = await local(["container", "start", id], signal);
      assert.equal(launched.code, 0);
      const running = await local(
        ["container", "inspect", "--format", "{{.State.Running}}", id],
        signal,
      );
      observedRunning = running.code === 0 && running.stdout.trim() === "true";
      if (signal.aborted) throw signal.reason;
      await delay(60_000, undefined, { signal });
    },
    (result) => {
      assert.equal(observedRunning, true);
      assert.equal(result.status, "timeout");
    },
    7500,
  );

  // Seed the durable state of an interrupted run before starting the real API.
  // The Docker job itself is created and left running by this synthetic rehearsal.
  interrupted = job();
  const db = await openDatabase(file);
  const at = Date.now();
  try {
    db.transaction(() => {
      db.connection
        .prepare(
          "INSERT INTO incidents (id,service_id,epoch,state,state_version,opened_at,active_analysis_id,active_proposal_id,active_validation_id) VALUES (?,?,1,'VALIDATING',3,?,?,?,?)",
        )
        .run(incident, DEMO_ID, at, analysis, proposal, interrupted.jobId);
      db.connection
        .prepare(
          "INSERT INTO analyses (id,incident_id,mode,outcome,baseline_revision,evidence_ids,provenance,started_at) VALUES (?,?,'fixture','valid',1,'[]','{}',?)",
        )
        .run(analysis, incident, at);
      db.connection
        .prepare(
          "INSERT INTO proposals (id,analysis_id,candidate_digest,epoch,base_revision,field,before,after,baseline_config,candidate_config) VALUES (?,?,?,1,1,'requestTimeoutMs','100','750',?,?)",
        )
        .run(
          proposal,
          analysis,
          interrupted.candidateDigest,
          JSON.stringify(original),
          JSON.stringify(next),
        );
      const admit = db.connection.prepare(
        "INSERT INTO validations (id,proposal_id,epoch,revision,candidate_digest,manifest_digest,image_digest,check_version,status,cleanup_status,started_at) VALUES (?,?,1,1,?,?,?,'checks-v1','running','pending',?)",
      );
      const binding = [
        proposal,
        interrupted.candidateDigest,
        digest(JSON.stringify(interrupted)),
        image,
        at,
      ];
      admit.run(interrupted.jobId, ...binding);
      assert.throws(() => admit.run(randomUUID(), ...binding), /UNIQUE/);
    });
  } finally {
    db.close();
  }

  const created = await command(createArgs(owner, interrupted));
  assert.equal(created.code, 0);
  const id = created.stdout.trim();
  assert.match(id, /^[a-f0-9]{64}$/);
  assert.equal((await command(["container", "start", id])).code, 0);
  const orphan = await command(["container", "inspect", "--format", "{{.State.Running}}", id]);
  assert.equal(orphan.stdout.trim(), "true");
  const start = performance.now();
  backend = fork("apps/api/dist/main.js", [], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      DATABASE_PATH: file,
      API_PORT: "43941",
      DEMO_PORT: "43942",
      OPERATOR_TOKEN: "synthetic-sandbox-edge-operator",
      DEMO_TOKEN: "synthetic-sandbox-edge-demo",
      AI_LIVE_ENABLED: "false",
      AI_DIAGNOSIS_LIVE_APPROVED: "false",
      AI_LIVE_ROUTES: "[]",
      LOG_LEVEL: "silent",
    },
  });
  const [ready] = await Promise.race([
    once(backend, "message", { signal: AbortSignal.timeout(25000) }),
    once(backend, "exit").then(([code]) => {
      throw new Error("API startup exited " + code);
    }),
  ]);
  assert.equal(ready, "ready");
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    const row = reopened
      .prepare("SELECT status,cleanup_status FROM validations WHERE id=?")
      .get(interrupted.jobId);
    assert.equal(row.status, "interrupted");
    assert.equal(row.cleanup_status, "clean");
    assert.equal(
      reopened.prepare("SELECT state FROM incidents WHERE id=?").get(incident).state,
      "VALIDATION_FAILED",
    );
    assert.equal(reopened.prepare("SELECT count(*) AS n FROM decisions").get().n, 0);
    assert.equal(reopened.prepare("SELECT count(*) AS n FROM recovery_attempts").get().n, 0);
  } finally {
    reopened.close();
  }
  await noJobs();
  console.log(
    JSON.stringify({
      case: "real API startup reconciles seeded interruption with actual orphan",
      elapsedMs: Math.round(performance.now() - start),
      duplicateSlotRejected: true,
      cleanup: "clean",
      incident: "VALIDATION_FAILED",
      recoveryAttempts: 0,
    }),
  );
} finally {
  try {
    await stopBackend();
  } finally {
    const removed = !interrupted || (await controller.cleanup(interrupted.jobId));
    await rm(folder, { recursive: true, force: true });
    assert(removed, "Unable to verify interrupted job cleanup");
  }
}
