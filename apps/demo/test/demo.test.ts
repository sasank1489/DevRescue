import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createDemoApp, loadDemoConfig } from "../src/app.js";

const token = "synthetic-demo-token-for-tests";
const config = loadDemoConfig({ DEMO_TOKEN: token });
const snapshot = {
  epoch: 1,
  configRevision: 7,
  scenario: "healthy",
  config: { requestTimeoutMs: 750, readinessMode: "accepting" },
} as const;
const probe = (app: ReturnType<typeof createDemoApp>, leg: string) =>
  request(app)
    .get("/probe/" + leg)
    .set("Host", "127.0.0.1:3002")
    .auth(token, { type: "bearer" });
describe("demo probes", () => {
  it("requires a loopback host and dedicated credential", async () => {
    const app = createDemoApp(config, async () => snapshot);
    await request(app).get("/probe/ready").set("Host", "127.0.0.1:3002").expect(401);
    await probe(app, "ready").set("Origin", "http://127.0.0.1:3000").expect(403);
  });
  it("reports the revision consumed on all healthy probe legs", async () => {
    const logger = vi.fn();
    const app = createDemoApp(config, async () => snapshot, logger);
    for (const leg of ["request", "ready", "regression"]) {
      const res = await probe(app, leg).expect(200);
      expect(res.body).toEqual({ ok: true, epoch: 1, configRevision: 7, code: "OK" });
    }
    expect(logger).toHaveBeenCalledTimes(3);
  });
  it("keeps regression independent and rejects unavailable runtime", async () => {
    const app = createDemoApp(config, async () => ({
      ...snapshot,
      config: { ...snapshot.config, readinessMode: "misconfigured" },
    }));
    await probe(app, "ready").expect(503);
    await probe(app, "regression").expect(200);
    const unavailable = createDemoApp(config, async () => {
      throw new Error("internal-canary");
    });
    const result = await probe(unavailable, "ready").expect(503);
    expect(result.body).toMatchObject({ configRevision: null, code: "RUNTIME_UNAVAILABLE" });
    expect(result.text).not.toContain("internal-canary");
  });
  it("rejects arbitrary hosts and unsafe credentials in configuration", () => {
    expect(() => loadDemoConfig({ DEMO_TOKEN: "bad" })).toThrow(/DEMO_TOKEN/);
    expect(() => loadDemoConfig({ DEMO_HOST: "0.0.0.0", DEMO_TOKEN: token })).toThrow(/DEMO_HOST/);
  });
});
