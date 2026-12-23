import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";

const folder = await mkdtemp(join(tmpdir(), "devrescue-smoke-"));
const file = join(folder, "smoke.sqlite");
const { io: connect } = createRequire(new URL("../apps/api/package.json", import.meta.url))(
  "socket.io-client",
);
const sockets = [];
const children = [];
const operator = "synthetic-smoke-operator-token";
const demo = "synthetic-smoke-demo-token";
const apiPort = "43901",
  demoPort = "43902";
const releaseTransients = process.argv.includes("--release-transients");
const env = {
  ...process.env,
  API_HOST: "127.0.0.1",
  DEMO_HOST: "127.0.0.1",
  API_PORT: apiPort,
  DEMO_PORT: demoPort,
  DATABASE_PATH: file,
  OPERATOR_TOKEN: operator,
  DEMO_TOKEN: demo,
  LOG_LEVEL: "silent",
  WEB_ORIGIN: "http://127.0.0.1:3000",
  AI_LIVE_ENABLED: "false",
  AI_LIVE_ROUTES: "[]",
  PROBE_INTERVAL_MS: releaseTransients ? "2000" : "600",
  PROBE_DEADLINE_MS: "1200",
};
async function start(entry) {
  const child = fork(entry, [], { env });
  children.push(child);
  const stopped = new Promise((_, reject) =>
    child.once("exit", (code) => reject(new Error("Early child exit: " + code))),
  );
  const [message] = await Promise.race([
    once(child, "message", { signal: AbortSignal.timeout(12000) }),
    stopped,
  ]);
  assert.equal(message, "ready");
}
async function get(port, path, token) {
  return fetch("http://127.0.0.1:" + port + path, {
    headers: token ? { Authorization: "Bearer " + token } : {},
    signal: AbortSignal.timeout(4000),
  });
}
const origin = "http://127.0.0.1:3000";
const apiUrl = "http://127.0.0.1:" + apiPort;
async function read(path) {
  const response = await get(apiPort, "/api/v1" + path, operator);
  assert.equal(response.status, 200);
  return (await response.json()).data;
}
async function post(path, data, key = randomUUID()) {
  const response = await fetch(apiUrl + "/api/v1" + path, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + operator,
      Origin: origin,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(5000),
  });
  const reply = await response.json();
  assert.equal(response.status, 200, JSON.stringify(reply.error));
  return reply.data;
}
async function until(label, check) {
  const deadline = performance.now() + 12000;
  do {
    const result = await check();
    if (result) return result;
    await delay(150);
  } while (performance.now() < deadline);
  throw new Error("Timed out: " + label);
}
async function openSocket() {
  const socket = connect(apiUrl, {
    auth: { token: operator },
    extraHeaders: { Origin: origin },
    reconnection: false,
    autoConnect: false,
  });
  sockets.push(socket);
  const ready = once(socket, "sync.ready", { signal: AbortSignal.timeout(5000) });
  socket.connect();
  assert.deepEqual((await ready)[0], { protocolVersion: 1 });
  return socket;
}
const failures = [];
let verifyAudit = false;
try {
  await start("apps/api/dist/main.js");
  assert.equal((await get(apiPort, "/api/v1/health/live")).status, 200);
  assert.equal((await get(apiPort, "/api/v1/health/ready")).status, 200);
  assert.equal(
    (await (await get(apiPort, "/api/v1/demo", operator)).json()).data.status,
    "unavailable",
  );
  await start("apps/demo/dist/main.js");
  for (const path of ["/probe/request", "/probe/ready", "/probe/regression"]) {
    const response = await get(demoPort, path, demo);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).configRevision, 0);
  }
  const response = await get(apiPort, "/api/v1/demo", operator);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.status, "healthy");
  let socket = await openSocket();
  const observed = [];
  socket.on("incident.changed", (event) => observed.push(event));
  await until(
    "initial healthy persisted probes",
    async () => (await read("/monitoring/status")).latest?.payload.outcome === "healthy",
  );
  let epoch = 0;
  for (const [index, scenario] of ["SCN-01", "SCN-02"].entries()) {
    const key = randomUUID();
    const started = await post("/demo/activate", { scenario, epoch }, key);
    assert.deepEqual(await post("/demo/activate", { scenario, epoch }, key), started);
    epoch = started.epoch;
    const incident = await until(scenario + " detected", async () => {
      const incidents = (await read("/incidents")).items.filter((item) => item.closedAt === null);
      assert(incidents.length <= 1);
      return incidents[0];
    });
    assert.equal(incident.state, "DETECTED");
    assert.equal(incident.fixtureEpoch, epoch);
    assert.equal(incident.scenarioProvenance, "synthetic_demo");
    const route = "/incidents/" + incident.id;
    const report = await until(scenario + " additional evidence", async () => {
      const evidence = await read(route + "/evidence");
      return evidence.items.filter(
        (row) => row.kind === "probe" && row.payload.outcome === "target_failure",
      ).length >= 4
        ? evidence
        : undefined;
    });
    assert(
      report.items.some(
        (row) =>
          row.kind === "log" &&
          row.payload.code === (index === 0 ? "REQUEST_TIMEOUT" : "READINESS_MISCONFIGURED"),
      ),
    );
    assert(
      report.items.every(
        (row) => row.fixtureEpoch === epoch && row.revision === started.configRevision,
      ),
    );
    assert((await read(route + "/timeline")).items.some((row) => row.type === "incident.detected"));
    assert.equal((await read("/incidents")).items.length, index + 1);
    await until("persisted socket notification", () =>
      observed.some((event) => event.incidentId === incident.id),
    );
    socket.close();
    epoch = (await post("/demo/reset", { epoch })).epoch;
    socket = await openSocket();
    socket.on("incident.changed", (event) => observed.push(event));
    const refresh = await read(route);
    assert.equal(refresh.incident.state, "CLOSED_BY_RESET");
    assert(refresh.snapshotSeq >= Math.max(...observed.map((event) => event.seq)));
    await until(
      "healthy probe after reset",
      async () => (await read("/monitoring/status")).latest?.payload.outcome === "healthy",
    );
    console.log(
      scenario + ": detected once, correlated evidence verified, reset and reconnect verified.",
    );
  }
  if (releaseTransients) {
    for (let trial = 1; trial <= 10; trial++) {
      const activated = await post("/demo/activate", { scenario: "SCN-01", epoch });
      await until("first qualifying failure", async () => {
        const { latest } = await read("/monitoring/status");
        return latest?.revision === activated.configRevision && latest.payload.failures === 1;
      });
      epoch = (await post("/demo/reset", { epoch: activated.epoch })).epoch;
      await until("healthy runtime after transient fault", async () => {
        const { latest } = await read("/monitoring/status");
        return latest?.fixtureEpoch === epoch && latest.payload.outcome === "healthy";
      });
      const { items } = await read("/monitoring/probes?limit=20");
      const qualifying = items.filter(
        (item) =>
          item.revision === activated.configRevision && item.payload.outcome === "target_failure",
      );
      assert.equal(qualifying.length, 1);
      assert.equal((await read("/incidents")).items.length, 2);
      console.log(JSON.stringify({ transientTrial: trial, qualifyingProbes: 1, newIncidents: 0 }));
    }
  }
  const gateway = await post("/ai/fixture-check", { epoch, script: ["transient", "success"] });
  assert.equal(gateway.ok, true);
  assert.equal(gateway.attempts, 2);
  assert.deepEqual(gateway.source, {
    mode: "fixture",
    provider: "fixture-b",
    model: "script-v1",
    cached: false,
  });
  const unavailable = await post("/ai/fixture-check", { epoch, script: ["transient", "invalid"] });
  assert.equal(unavailable.code, "AI_UNAVAILABLE");
  assert.equal(unavailable.attempts, 2);
  const usage = await read("/providers/usage");
  assert(usage.items.length >= 4);
  assert(
    usage.items.every(
      (row) => row.mode === "fixture" && Number.isFinite(Date.parse(row.startedAt)),
    ),
  );
  verifyAudit = true;
  console.log(
    "Fixture gateway: two-attempt failover and explicit exhaustion verified, with fixture-only usage.",
  );
} catch (error) {
  failures.push(error);
} finally {
  sockets.forEach((socket) => socket.close());
  for (const child of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const exit = once(child, "exit", { signal: AbortSignal.timeout(5000) });
    if (child.connected) child.send("shutdown");
    try {
      const [code] = await exit;
      assert.equal(code, 0);
    } catch (error) {
      if (child.exitCode === null && child.signalCode === null) {
        const killed = once(child, "exit");
        child.kill();
        await killed;
      }
      failures.push(error);
    }
  }
  try {
    if (verifyAudit) {
      const persisted = new DatabaseSync(file, { readOnly: true });
      try {
        const modes = persisted
          .prepare("SELECT DISTINCT source FROM audit_events WHERE type LIKE 'gateway.%'")
          .all();
        assert.deepEqual(
          modes.map((row) => row.source),
          ["fixture"],
        );
        assert.equal(
          persisted
            .prepare("SELECT count(*) AS n FROM incidents WHERE state='CLOSED_BY_RESET'")
            .get().n,
          2,
        );
        console.log(
          "SQLite reopen: two closed fixture incidents and fixture audit provenance verified.",
        );
      } finally {
        persisted.close();
      }
    }
  } catch (error) {
    failures.push(error);
  }
  await rm(folder, { recursive: true, force: true });
}
if (failures.length) throw new AggregateError(failures, "Process smoke failed");
console.log("Temporary services stopped and smoke database removed.");
