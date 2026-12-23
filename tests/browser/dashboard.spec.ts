import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { freemem, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const token = "synthetic-browser-operator-only";
const demoToken = "synthetic-browser-demo-token-only";
const docker = Boolean(process.env.DEVRESCUE_SANDBOX_IMAGE_ID);
const rollback = process.env.DEVRESCUE_BROWSER_ROLLBACK === "true";
const phase = process.env.DEVRESCUE_BROWSER_PHASE;
const screenshots =
  "codex-evidence/local/phase-" +
  (phase === "07" || phase === "08" || phase === "09" ? phase : "06");
const children: ChildProcess[] = [];
let api: ChildProcess;
let serviceEnv: NodeJS.ProcessEnv;
let directory: string | undefined;
let hostSampler: ReturnType<typeof setInterval> | undefined;
const hostSamples: { at: string; usedMiB: number }[] = [];

async function startService(entry: string) {
  const child = fork(entry, [], { env: serviceEnv, execArgv: ["--max-old-space-size=112"] });
  children.push(child);
  const [message] = await Promise.race([
    once(child, "message", { signal: AbortSignal.timeout(25_000) }),
    once(child, "exit").then(([code]) => {
      throw new Error("Local service exited early: " + code);
    }),
  ]);
  expect(message).toBe("ready");
  return child;
}

async function stopService(child: ChildProcess) {
  if (child.exitCode != null || child.signalCode != null) return;
  const exiting = once(child, "exit", { signal: AbortSignal.timeout(12_000) });
  if (child.connected) child.send("shutdown", () => {});
  try {
    const [code] = await exiting;
    expect(code).toBe(0);
  } catch (error) {
    if (child.exitCode == null && child.signalCode == null) {
      const killed = once(child, "exit");
      child.kill();
      await killed;
    }
    throw error;
  }
}

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "devrescue-dashboard-"));
  await mkdir(screenshots, { recursive: true });
  if (phase === "08" || phase === "09") {
    const sample = () =>
      hostSamples.push({
        at: new Date().toISOString(),
        usedMiB: Math.round((totalmem() - freemem()) / 2 ** 20),
      });
    sample();
    hostSampler = setInterval(sample, 1000);
  }
  serviceEnv = {
    ...process.env,
    NODE_ENV: "test",
    API_HOST: "127.0.0.1",
    API_PORT: "43921",
    DEMO_HOST: "127.0.0.1",
    DEMO_PORT: "43922",
    WEB_ORIGIN: "http://127.0.0.1:43920",
    DATABASE_PATH: join(directory, "browser.sqlite"),
    OPERATOR_TOKEN: token,
    DEMO_TOKEN: demoToken,
    LOG_LEVEL: "silent",
    AI_LIVE_ENABLED: "false",
    AI_DIAGNOSIS_LIVE_APPROVED: "false",
    AI_LIVE_ROUTES: "[]",
    PROBE_INTERVAL_MS: "800",
    PROBE_DEADLINE_MS: "1500",
    DEVRESCUE_TEST_LIVE_FAILURE: rollback ? "candidate-regression" : "",
  };
  api = await startService("apps/api/dist/main.js");
  await startService("apps/demo/dist/main.js");
});

test.afterAll(async () => {
  try {
    const stopped = await Promise.allSettled(children.reverse().map(stopService));
    expect(stopped.filter((item) => item.status === "rejected")).toEqual([]);
  } finally {
    clearInterval(hostSampler);
    if (directory) await rm(directory, { recursive: true, force: true });
    if (hostSamples.length) {
      await writeFile(
        join(screenshots, rollback ? "host-rollback.json" : "host-browser.json"),
        JSON.stringify(hostSamples, null, 2),
      );
    }
  }
});

async function signIn(page: Page, value = token) {
  await page.getByRole("button", { name: "Connect operator", exact: true }).first().click();
  await page.getByLabel("Operator token").fill(value);
  await page.getByRole("dialog").getByRole("button", { name: "Connect", exact: true }).click();
}

async function activateAndDiagnose(page: Page, scenario: "SCN-01" | "SCN-02" | "SCN-03") {
  await page.getByRole("link", { name: "Simulation Lab", exact: true }).click();
  await page.getByRole("button", { name: "Activate " + scenario, exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Confirm activation", exact: true })
    .click();
  await page.getByRole("link", { name: "Open detected incident" }).click({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Approve candidate", exact: true })).toBeDisabled();
  await expect(page.getByRole("heading", { name: "Evidence", exact: true })).toBeVisible();
  if (scenario === "SCN-01") {
    const id = new URL(page.url()).hash.split("/").at(-1);
    const result = await page.request.get(
      "http://127.0.0.1:43921/api/v1/incidents/" + id + "/evidence",
      {
        headers: { Authorization: "Bearer " + token },
      },
    );
    expect(result.ok()).toBe(true);
    const { data } = await result.json();
    const probe = data.items.find((item: { kind: string }) => item.kind === "probe");
    expect(probe).toBeTruthy();
    const textCanary = '<strong data-evidence-canary="literal">Security canary</strong>';
    const sent = await page.request.post("http://127.0.0.1:43921/internal/v1/logs", {
      headers: { Authorization: "Bearer " + demoToken },
      data: {
        id: randomUUID(),
        epoch: probe.fixtureEpoch,
        revision: probe.revision,
        correlationId: probe.correlationId,
        observedAt: new Date().toISOString(),
        severity: "warn",
        code: "REQUEST_TIMEOUT",
        message: textCanary,
      },
    });
    expect(sent.status()).toBe(204);
    await expect(page.getByText(textCanary, { exact: false })).toBeVisible();
    await expect(page.locator("[data-evidence-canary]")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Request fixture diagnosis" }).click();
  await expect(page.getByText("Fixture diagnosis · local", { exact: true })).toBeVisible();
  const expected = { "SCN-01": "750 ms", "SCN-02": "Accepting", "SCN-03": "200 ms" };
  await expect(page.getByText(expected[scenario], { exact: true })).toBeVisible();
}

async function reset(page: Page) {
  await page.getByRole("link", { name: "Simulation Lab", exact: true }).click();
  await page.getByRole("button", { name: "Reset fixture" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm reset" }).click();
  await expect(page.getByText(/Fixture healthy/)).toBeVisible();
}

async function verifyBackendRestart(page: Page) {
  const id = new URL(page.url()).hash.split("/").at(-1);
  const origin = "http://127.0.0.1:43921/api/v1";
  const incidentUrl = origin + "/incidents/" + id;
  async function read(url: string) {
    const response = await page.request.get(url, { headers: { Authorization: "Bearer " + token } });
    expect(response.ok()).toBe(true);
    return (await response.json()).data;
  }
  const timeline = await read(incidentUrl + "/timeline?limit=100");
  const before = await read(origin + "/demo");
  await stopService(api);
  await expect(page.getByText("Updates disconnected", { exact: true })).toBeVisible();
  const refreshed = page.waitForResponse(
    (response) => response.url() === incidentUrl && response.ok(),
  );
  api = await startService("apps/api/dist/main.js");
  await expect(page.getByText("Live updates", { exact: true })).toBeVisible();
  await refreshed;
  const after = await read(incidentUrl + "/timeline?limit=100");
  const seen = new Set(after.items.map((item: { seq: number }) => item.seq));
  expect(seen.size).toBe(after.items.length);
  expect(after.items.slice(0, timeline.items.length)).toEqual(timeline.items);
  expect(after.snapshotSeq).toBeGreaterThanOrEqual(timeline.snapshotSeq);
  expect((await read(origin + "/demo")).configRevision).toBe(before.configRevision);
}

test("authenticates against the actual API, reconnects and renders a responsive overview", async ({
  page,
  context,
}) => {
  const cspErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("Content Security Policy"))
      cspErrors.push(message.text());
  });
  const response = await page.goto("/");
  const policy = response?.headers()["content-security-policy"];
  expect(policy).toMatch(/script-src [^;]*'nonce-[^']+'/);
  expect(policy).not.toContain("unsafe-eval");
  expect(policy?.match(/script-src ([^;]+)/)?.[1]).not.toContain("unsafe-inline");
  expect(policy).toContain("frame-ancestors 'none'");
  expect(response?.headers()["x-frame-options"]).toBe("DENY");
  expect(response?.headers()["cache-control"]).toContain("no-store");
  const second = await page.request.get("/");
  expect(second.headers()["content-security-policy"]).not.toBe(policy);
  await page.getByRole("button", { name: "Connect operator", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await signIn(page, "synthetic-invalid-token-example");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("token was rejected");
  await page.getByLabel("Operator token").fill(token);
  await page.getByRole("dialog").getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Live updates", { exact: true })).toBeVisible();
  await expect(page.getByText(/Latest request/)).toBeVisible({ timeout: 25_000 });
  if (phase === "07" || phase === "08" || phase === "09") {
    const diagnostics = await context.newCDPSession(page);
    try {
      await diagnostics.send("Performance.enable");
      const { metrics } = await diagnostics.send("Performance.getMetrics");
      const heap = metrics.filter(
        ({ name }) => name === "JSHeapUsedSize" || name === "JSHeapTotalSize",
      );
      await writeFile(join(screenshots, "edge-renderer-heap.json"), JSON.stringify(heap, null, 2));
    } finally {
      await diagnostics.detach();
    }
  }
  await page.screenshot({ path: join(screenshots, "overview.png"), animations: "disabled" });
  await context.setOffline(true);
  await expect(page.getByText("Updates disconnected", { exact: true })).toBeVisible();
  const refreshed = page.waitForResponse(
    (response) =>
      response.url() === "http://127.0.0.1:43921/api/v1/monitoring/status" && response.ok(),
  );
  await context.setOffline(false);
  await expect(page.getByText("Live updates", { exact: true })).toBeVisible();
  await refreshed;
  await expect(page.getByRole("heading", { name: "Operations overview" })).toBeVisible();

  for (const [label, title] of [
    ["Incidents", "Incidents"],
    ["Sandbox", "Sandbox"],
    ["Audit History", "Audit history"],
    ["Settings", "Settings"],
  ]) {
    await page.getByRole("link", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  }

  await page.getByRole("link", { name: "AI Gateway", exact: true }).click();
  await page.getByLabel("Routing scenario").selectOption("failover");
  await page.getByRole("button", { name: "Run fixture check" }).click();
  await expect(page.getByText(/Failover completed/)).toBeVisible();
  await page.getByLabel("Routing scenario").selectOption("exhausted");
  await page.getByRole("button", { name: "Run fixture check" }).click();
  await expect(page.getByText("AI unavailable", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Overview", exact: true }).click();

  await page.setViewportSize({ width: 850, height: 820 });
  await expect(page.getByRole("heading", { name: "Operations overview" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(850);
  await page.setViewportSize({ width: 390, height: 820 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: "Monitoring", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Monitoring", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({
    path: join(screenshots, "mobile-monitoring.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Use light theme" }).click();
  await expect(page.locator("[data-theme]")).toHaveAttribute("data-theme", "light");
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]),
  ).toEqual([0, 0, ""]);
  expect(cspErrors).toEqual([]);
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole("button", { name: "Disconnect operator", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Connect operator", exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("Live updates", { exact: true })).toHaveCount(0);
  await page.route("http://127.0.0.1:43921/api/v1/meta", (route) => route.abort());
  await signIn(page);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "The local API could not be reached",
  );
});

test("shows actual fixture diagnosis and drives guarded Docker recovery when configured", async ({
  page,
}) => {
  await page.goto("/");
  await signIn(page);
  await activateAndDiagnose(page, "SCN-01");
  if (!docker) {
    await expect(page.getByText(/Docker validation unavailable/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Start sandbox validation" })).toBeDisabled();
    await verifyBackendRestart(page);
    await reset(page);
    return;
  }
  await page.getByRole("button", { name: "Start sandbox validation" }).click();
  const approve = page.getByRole("button", { name: "Approve candidate", exact: true });
  await expect(approve).toBeEnabled({ timeout: 55_000 });
  await expect(page.getByText("Actual Docker execution", { exact: true })).toBeVisible();
  await approve.click();
  await expect(page.getByRole("dialog")).toContainText("live configuration change");
  await page.keyboard.press("Escape");
  await expect(approve).toBeFocused();
  await approve.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm approval" }).click();
  await expect(page.getByText("Recovered", { exact: true }).first()).toBeVisible({
    timeout: 28_000,
  });
  await expect(page.getByText("3 / 3", { exact: true })).toBeVisible();
  await verifyBackendRestart(page);
  await page.screenshot({
    path: join(screenshots, "recovery.png"),
    animations: "disabled",
    fullPage: true,
  });
  await page.reload();
  await signIn(page);
  await expect(page.getByText("Recovered", { exact: true }).first()).toBeVisible();
  await reset(page);
});

test("blocks the ineffective Docker candidate", async ({ page }) => {
  test.skip(!docker, "Requires the configured and approved local Docker validation image");
  await page.goto("/");
  await signIn(page);
  await activateAndDiagnose(page, "SCN-03");
  await page.getByRole("button", { name: "Start sandbox validation" }).click();
  await expect(page.getByText("Failed validation blocks approval.")).toBeVisible({
    timeout: 55_000,
  });
  await expect(page.getByRole("button", { name: "Approve candidate", exact: true })).toBeDisabled();
  await expect(page.getByText("Actual Docker execution", { exact: true })).toBeVisible();
  await reset(page);
});

test("recovers the readiness misconfiguration after Docker validation", async ({ page }) => {
  test.skip(!docker, "Requires the configured and approved local Docker validation image");
  await page.goto("/");
  await signIn(page);
  await activateAndDiagnose(page, "SCN-02");
  await page.getByRole("button", { name: "Start sandbox validation" }).click();
  const approve = page.getByRole("button", { name: "Approve candidate", exact: true });
  await expect(approve).toBeEnabled({ timeout: 55_000 });
  await expect(page.getByText("Actual Docker execution", { exact: true })).toBeVisible();
  await page
    .locator("[data-slot='card']")
    .filter({ has: page.getByRole("heading", { name: "Sandbox validation" }) })
    .getByText("Readiness misconfigured", { exact: true })
    .waitFor({ state: "visible" });
  await approve.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm approval" }).click();
  await expect(page.getByText("Recovered", { exact: true }).first()).toBeVisible({
    timeout: 28_000,
  });
  await expect(page.getByText("3 / 3", { exact: true })).toBeVisible();
  await reset(page);
});

test("shows restored configuration with an unhealthy service after rollback", async ({ page }) => {
  test.skip(!docker || !rollback, "Requires the separately selected Docker rollback fixture");
  await page.goto("/");
  await signIn(page);
  await activateAndDiagnose(page, "SCN-01");
  await page.getByRole("button", { name: "Start sandbox validation" }).click();
  const approve = page.getByRole("button", { name: "Approve candidate", exact: true });
  await expect(approve).toBeEnabled({ timeout: 55_000 });
  await approve.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm approval" }).click();
  await expect(page.getByText("Rollback complete", { exact: true }).first()).toBeVisible({
    timeout: 55_000,
  });
  await expect(
    page.getByText("Post-rollback service health", { exact: true }).locator(".."),
  ).toContainText("Unhealthy");
  await expect(
    page.getByText("Rollback configuration", { exact: true }).locator(".."),
  ).toContainText("Restored");
  await page.screenshot({
    path: join(screenshots, "rollback.png"),
    animations: "disabled",
    fullPage: true,
  });
  await reset(page);
});
