import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const folder = await mkdtemp(join(tmpdir(), "devrescue-smoke-"));
const children = [];
const operator = "synthetic-smoke-operator-token";
const demo = "synthetic-smoke-demo-token";
const apiPort = "43901",
  demoPort = "43902";
const env = {
  ...process.env,
  API_HOST: "127.0.0.1",
  DEMO_HOST: "127.0.0.1",
  API_PORT: apiPort,
  DEMO_PORT: demoPort,
  DATABASE_PATH: join(folder, "smoke.sqlite"),
  OPERATOR_TOKEN: operator,
  DEMO_TOKEN: demo,
  LOG_LEVEL: "silent",
  AI_LIVE_ENABLED: "false",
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
const failures = [];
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
  console.log(
    "Process smoke: API liveness/readiness, independent demo probes, and actual demo status passed.",
  );
} catch (error) {
  failures.push(error);
} finally {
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
  await rm(folder, { recursive: true, force: true });
}
if (failures.length) throw new AggregateError(failures, "Process smoke failed");
console.log("Temporary services stopped and smoke database removed.");
