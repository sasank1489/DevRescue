import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { availableParallelism, cpus, freemem, tmpdir, totalmem } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { clearInterval, setInterval } from "node:timers";
import { setTimeout as delay } from "node:timers/promises";
import { DEMO_ID } from "@devrescue/contracts";

const includeWeb = process.argv.includes("--web");
const directory = await mkdtemp(join(tmpdir(), "devrescue-bench-"));
const file = join(directory, "bench.sqlite");
const origin = "http://127.0.0.1:43930";
const api = "http://127.0.0.1:43931/api/v1";
const token = "synthetic-performance-operator";
const children = [];
const startup = {};
const samples = 16;
const warmup = 3;
const mib = (bytes) => Math.round(bytes / 1048576);
const hostSamples = [mib(totalmem() - freemem())];
const clock = setInterval(() => hostSamples.push(mib(totalmem() - freemem())), 1000);
const env = {
  ...process.env,
  NODE_ENV: "test",
  NEXT_TELEMETRY_DISABLED: "1",
  WEB_ORIGIN: origin,
  DEVRESCUE_WEB_API_PORT: "43931",
  API_PORT: "43931",
  DEMO_PORT: "43932",
  API_HOST: "127.0.0.1",
  DEMO_HOST: "127.0.0.1",
  DATABASE_PATH: file,
  OPERATOR_TOKEN: token,
  DEMO_TOKEN: "synthetic-performance-demo",
  LOG_LEVEL: "silent",
  PROBE_INTERVAL_MS: "2000",
  PROBE_DEADLINE_MS: "1500",
  AI_LIVE_ENABLED: "false",
  AI_DIAGNOSIS_LIVE_APPROVED: "false",
  AI_LIVE_ROUTES: "[]",
};
for (const name of [
  "DEVRESCUE_TEST_LIVE_FAILURE",
  "DEVRESCUE_SANDBOX_IMAGE_ID",
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
])
  delete env[name];

async function waitFor(check, budget = 15_000) {
  const until = performance.now() + budget;
  do {
    const value = await check();
    if (value) return value;
    await delay(125);
  } while (performance.now() < until);
  throw new Error("Benchmark timed out waiting for a local service or incident");
}
async function start(name, entry, args = [], cwd = ".") {
  const at = performance.now();
  const child = fork(entry, args, {
    cwd,
    env: name === "web" ? { ...env, NODE_ENV: "production" } : env,
    stdio: ["ignore", "ignore", "inherit", "ipc"],
    execArgv: ["--max-old-space-size=256"],
  });
  children.push({ child, name });
  const exited = once(child, "exit").then(([code]) => {
    throw new Error(name + " exited: " + code);
  });
  if (name === "web")
    await Promise.race([
      exited,
      waitFor(async () => {
        try {
          return await page();
        } catch {
          return undefined;
        }
      }),
    ]);
  else {
    const [message] = await Promise.race([
      once(child, "message", { signal: AbortSignal.timeout(15000) }),
      exited,
    ]);
    assert.equal(message, "ready");
  }
  startup[name] = Math.round(performance.now() - at);
}

async function page(path = "/") {
  const response = await fetch(origin + path, {
    signal: AbortSignal.timeout(4000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Unexpected dashboard status: " + response.status);
  return await response.text();
}
async function call(path, body) {
  const response = await fetch(api + path, {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
    headers: {
      Authorization: "Bearer " + token,
      ...(body
        ? {
            Origin: origin,
            "Content-Type": "application/json",
            "Idempotency-Key": randomUUID(),
          }
        : {}),
    },
    signal: AbortSignal.timeout(5000),
    redirect: "error",
  });
  assert.equal(response.status, 200, path + " status");
  return (await response.json()).data;
}
function stats(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const round = (value) => Number(value.toFixed(2));
  const middle = Math.floor(sorted.length / 2);
  return {
    n: sorted.length,
    mean: round(sorted.reduce((sum, n) => sum + n, 0) / sorted.length),
    median: round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2),
    p95: round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
    min: round(sorted[0]),
    max: round(sorted.at(-1)),
  };
}
async function measure(nodes) {
  const results = Object.fromEntries(Object.keys(nodes).map((name) => [name, []]));
  for (let index = 0; index < warmup + samples; index++) {
    for (const [name, operation] of Object.entries(nodes)) {
      const start = performance.now();
      await operation();
      if (index >= warmup) results[name].push(performance.now() - start);
    }
  }
  return Object.fromEntries(Object.entries(results).map(([name, values]) => [name, stats(values)]));
}
function historicalCases() {
  const db = new DatabaseSync(file, { timeout: 250, enableForeignKeyConstraints: true });
  try {
    db.exec("BEGIN IMMEDIATE");
    const insert = db.prepare(
      "INSERT INTO incidents(id,service_id,epoch,state,state_version,opened_at,closed_at) VALUES (?,?,?,'CLOSED_BY_RESET',1,?,?)",
    );
    const event = db.prepare(
      "INSERT INTO audit_events(incident_id,type,actor,source,payload,occurred_at) VALUES (?,'incident.detected','devrescue','synthetic_demo',?,?)",
    );
    for (let index = 0; index < 40; index++) {
      const at = Date.now() - (index + 1) * 60_000;
      const id = randomUUID();
      insert.run(id, DEMO_ID, index + 10, at, at + 1000);
      event.run(
        id,
        JSON.stringify({ revision: index, summary: "Synthetic benchmark history" }),
        at,
      );
    }
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}
function queryPlans(incident) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const explain = (sql, ...values) =>
      db
        .prepare("EXPLAIN QUERY PLAN " + sql)
        .all(...values)
        .map((row) => row.detail);
    return {
      incidents: explain(
        "SELECT * FROM incidents WHERE service_id=? AND (opened_at,id)<(?,?) ORDER BY opened_at DESC,id DESC LIMIT 50",
        DEMO_ID,
        Number.MAX_SAFE_INTEGER,
        "",
      ),
      evidence: explain(
        "SELECT * FROM evidence WHERE incident_id=? AND (observed_at,id)>(?,?) ORDER BY observed_at,id LIMIT 24",
        incident,
        0,
        "",
      ),
      timeline: explain(
        "SELECT * FROM audit_events WHERE incident_id=? AND seq>? ORDER BY seq LIMIT 30",
        incident,
        0,
      ),
      providerUsage: explain(
        "SELECT * FROM provider_usage ORDER BY started_at DESC,rowid DESC LIMIT 24",
      ),
    };
  } finally {
    db.close();
  }
}
function processMemory() {
  if (process.platform !== "win32") return null;
  const ids = children.map(({ child }) => child.pid);
  const output = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-Process -Id " +
        ids.join(",") +
        " | ForEach-Object { Write-Output ($_.Id.ToString() + ',' + $_.WorkingSet64.ToString()) }",
    ],
    { encoding: "utf8", timeout: 8000 },
  );
  const sizes = new Map(
    output
      .trim()
      .split(/\r?\n/)
      .map((row) => row.split(",").map(Number)),
  );
  return Object.fromEntries(children.map(({ child, name }) => [name, mib(sizes.get(child.pid))]));
}

async function stopChildren() {
  const failures = [];
  for (const { child, name } of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const finished = once(child, "exit", { signal: AbortSignal.timeout(8000) });
    if (name === "web" || !child.connected) child.kill();
    else child.send("shutdown");
    try {
      await finished;
    } catch (error) {
      failures.push(error);
      if (child.exitCode === null && child.signalCode === null) {
        const killed = once(child, "exit", { signal: AbortSignal.timeout(3000) });
        child.kill();
        await killed.catch((failure) => failures.push(failure));
      }
    }
  }
  if (failures.length) throw new AggregateError(failures, "Benchmark process cleanup failed");
}

let summary;
try {
  await start("api", resolve("apps/api/dist/main.js"));
  await start("demo", resolve("apps/demo/dist/main.js"));
  let assets;
  if (includeWeb) {
    await start(
      "web",
      resolve("node_modules/next/dist/bin/next"),
      ["start", "-H", "127.0.0.1", "-p", "43930"],
      resolve("apps/web"),
    );
    const html = await page();
    const scripts = [
      ...new Set(
        [...html.matchAll(/<script[^>]*\bsrc="(\/_next\/static\/[^"]+\.js)"/g)].map(
          (match) => match[1],
        ),
      ),
    ];
    let javascriptBytes = 0;
    for (const path of scripts) javascriptBytes += Buffer.byteLength(await page(path));
    assets = {
      htmlBytes: Buffer.byteLength(html),
      javascriptBytes,
      initialScriptCount: scripts.length,
    };
  }
  await waitFor(
    async () => (await call("/monitoring/status")).latest?.payload.outcome === "healthy",
  );
  const idleWorkingSetMiB = processMemory();
  historicalCases();
  const { epoch } = await call("/demo");
  await call("/demo/activate", { epoch, scenario: "SCN-02" });
  const activated = performance.now();
  const active = await waitFor(async () =>
    (await call("/incidents?limit=1")).items.find((item) => item.closedAt === null),
  );
  const detectionMs = Math.round(performance.now() - activated);
  const target = "/incidents/" + active.id;
  const current = await call("/demo");
  async function fixture() {
    const result = await call("/ai/fixture-check", {
      epoch: current.epoch,
      script: ["success", "success"],
    });
    assert(result.ok);
    return result.source.cached;
  }
  await fixture();
  const timingsMs = await measure({
    live: () => call("/health/live"),
    ready: () => call("/health/ready"),
    monitor: () => call("/monitoring/status"),
    incidents: () => call("/incidents?limit=50"),
    detail: () => call(target),
    evidence: () => call(target + "/evidence?limit=24"),
    timeline: () => call(target + "/timeline?limit=30"),
    providers: () => call("/providers/health"),
    fixtureCache: async () => assert.equal(await fixture(), true),
    ...(includeWeb ? { html: () => page() } : {}),
  });
  summary = {
    timestamp: new Date().toISOString(),
    node: process.version,
    cpu: cpus()[0]?.model,
    logicalCpus: availableParallelism(),
    archivedIncidents: 40,
    warmup,
    samples,
    startupMs: startup,
    monitorIntervalMs: 2000,
    detectAfterReceiptMs: detectionMs,
    timingsMs,
    idleWorkingSetMiB,
    finalWorkingSetMiB: processMemory(),
    assets,
    queryPlans: queryPlans(active.id),
    initialHostUsedMiB: hostSamples[0],
    sampledPeakHostUsedMiB: Math.max(...hostSamples),
    hostSampleCount: hostSamples.length,
  };
} finally {
  clearInterval(clock);
  try {
    await stopChildren();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
console.log(JSON.stringify(summary, null, 2));
