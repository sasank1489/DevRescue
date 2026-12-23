import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_ID } from "@devrescue/contracts";
import type { GatewayRequest } from "@devrescue/contracts";
import { openDatabase } from "../src/db/database.js";
import type { Database } from "../src/db/database.js";
import { Gateway } from "../src/ai/gateway.js";
import {
  fixtureAdapters,
  fixtureBudget,
  FREE_MODELS,
  loadLiveAdapters,
} from "../src/ai/providers.js";
import type { Provider } from "../src/ai/providers.js";

let folder: string, db: Database, time: number;
const options = { deadlineMs: 1000, attemptMs: 60, cacheMs: 1000 };
const liveBudget = {
  requestsPerMinute: 5,
  requestsPerDay: 20,
  inputTokensPerMinute: 6000,
  inputTokensPerDay: 120_000,
  outputTokensPerMinute: 2000,
  outputTokensPerDay: 20_000,
};
const request = (revision = 0, mode: GatewayRequest["mode"] = "fixture"): GatewayRequest => ({
  mode,
  epoch: 1,
  configRevision: revision,
  correlationId: randomUUID(),
  schemaVersion: 1,
  promptVersion: 1,
  evidence: [{ id: DEMO_ID, code: "OK", outcome: "healthy" }],
});
const build = (routes = fixtureAdapters()) =>
  new Gateway(
    db,
    routes,
    () => {},
    () => time,
    options,
  );
const output = { status: "accepted", evidenceIds: [DEMO_ID] };
const sampleResponse = (provider: Provider, content: unknown = output) => {
  const model = FREE_MODELS[provider];
  return Response.json(
    provider === "gemini"
      ? {
          modelVersion: model,
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: JSON.stringify(content) }] },
            },
          ],
          usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 6 },
        }
      : {
          model,
          choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }],
          usage: { prompt_tokens: 20, completion_tokens: 6, cost: 0 },
        },
  );
};
function liveEnv(provider: Provider, overrides: Record<string, unknown> = {}): NodeJS.ProcessEnv {
  return {
    AI_LIVE_ENABLED: "true",
    GEMINI_API_KEY: "synthetic-gemini-key-for-test",
    GROQ_API_KEY: "synthetic-groq-key-for-test",
    OPENROUTER_API_KEY: "synthetic-openrouter-key-for-test",
    AI_LIVE_ROUTES: JSON.stringify([
      {
        provider,
        model: FREE_MODELS[provider],
        enabled: true,
        accountScope: "test",
        freeConfirmed: true,
        verifiedAt: new Date(time - 10000).toISOString(),
        expiresAt: new Date(time + 3600000).toISOString(),
        budget: liveBudget,
        ...overrides,
      },
    ]),
  };
}
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "devrescue-gateway-"));
  db = await openDatabase(join(folder, "test.sqlite"));
  time = Date.now();
});
afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

describe("gateway", () => {
  it("uses route order and caches only validated successes across gateway instances", async () => {
    const routes = fixtureAdapters().reverse();
    expect(await build(routes).run(request())).toMatchObject({
      ok: true,
      attempts: 1,
      source: { provider: "fixture-b", cached: false },
    });
    expect(await build(routes).run(request())).toMatchObject({
      ok: true,
      attempts: 0,
      source: { provider: "fixture-b", cached: true },
    });
    time += 1001;
    expect(await build(routes).run(request())).toMatchObject({ ok: true, attempts: 1 });
    expect(db.connection.prepare("SELECT count(*) AS n FROM provider_usage").get()?.n).toBe(2);
  });
  it.each(["timeout", "rate_limit", "transient", "invalid"] as const)(
    "fails over on %s",
    async (outcome) => {
      const gateway = build();
      for (let revision = 0; revision < 5; revision++) {
        time += 61_000;
        expect(await gateway.run(request(revision), [outcome, "success"])).toMatchObject({
          ok: true,
          attempts: 2,
          source: { mode: "fixture", provider: "fixture-b", cached: false },
        });
      }
      expect(db.connection.prepare("SELECT count(*) AS n FROM provider_usage").get()?.n).toBe(10);
    },
  );
  it("never exceeds two attempts and persists explicit unavailable outcomes", async () => {
    const routes = fixtureAdapters();
    const extra = {
      ...routes[1]!,
      id: "fixture-c",
      quotaScope: "fixture-c",
      prepare: vi.fn(routes[1]!.prepare),
    };
    expect(await build([...routes, extra]).run(request(), ["transient", "invalid"])).toMatchObject({
      ok: false,
      mode: "fixture",
      code: "AI_UNAVAILABLE",
      attempts: 2,
      reasons: ["transient", "invalid_response"],
    });
    expect(extra.prepare).not.toHaveBeenCalled();
    expect(
      db.connection.prepare("SELECT type FROM audit_events ORDER BY seq DESC LIMIT 1").get()?.type,
    ).toBe("gateway.unavailable");
  });
  it("opens a circuit after repeated failures and closes it on one successful half-open trial", async () => {
    const g = build();
    for (let i = 0; i < 2; i++) await g.run(request(i), ["transient", "success"]);
    expect(g.health()[0]).toMatchObject({ circuit: "open" });
    const resumed = build();
    expect(await resumed.run(request(2))).toMatchObject({
      attempts: 1,
      source: { provider: "fixture-b" },
    });
    time += 30_001;
    expect(await resumed.run(request(3))).toMatchObject({ source: { provider: "fixture-a" } });
    expect(resumed.health()[0]).toMatchObject({ circuit: "closed" });
  });
  it("persists rate cooldown and quota reservations without charging cache hits", async () => {
    const routes = fixtureAdapters({ ...fixtureBudget, requestsPerMinute: 1 });
    const g = build(routes);
    await g.run(request(), ["rate_limit", "success"]);
    expect(await build(routes).run(request(), ["rate_limit", "success"])).toMatchObject({
      attempts: 0,
      source: { cached: true },
    });
    expect(await g.run(request(1))).toMatchObject({
      ok: false,
      attempts: 0,
      reasons: ["cooldown", "quota"],
    });
    time += 60_001;
    expect(await build(routes).run(request(2))).toMatchObject({
      ok: true,
      source: { provider: "fixture-a" },
    });
  });
  it("reopens a failed half-open trial and skips subsequent requests during cooldown", async () => {
    const gateway = build();
    await gateway.run(request(0), ["transient", "success"]);
    await gateway.run(request(1), ["transient", "success"]);
    time += 30_001;
    expect(await gateway.run(request(2), ["transient", "success"])).toMatchObject({
      attempts: 2,
      source: { provider: "fixture-b" },
    });
    expect(gateway.health()[0]).toMatchObject({ circuit: "open" });
    expect(await build().run(request(3))).toMatchObject({
      attempts: 1,
      source: { provider: "fixture-b" },
    });
    time += 30_001;
    expect(await build().run(request(4))).toMatchObject({ source: { provider: "fixture-a" } });
  });
  it("isolates fixture and live cache keys and revalidates on revision change", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => sampleResponse("gemini"));
    const routes = [...fixtureAdapters(), ...loadLiveAdapters(liveEnv("gemini"), transport)];
    expect(await build(routes).run(request())).toMatchObject({ source: { mode: "fixture" } });
    expect(await build(routes).run(request(0, "live"))).toMatchObject({
      attempts: 1,
      source: { mode: "live", cached: false },
    });
    expect(await build(routes).run(request(0, "live"))).toMatchObject({
      attempts: 0,
      source: { mode: "live", cached: true },
    });
    expect(await build(routes).run(request(1, "live"))).toMatchObject({ attempts: 1 });
    expect(await build(routes).run(request())).toMatchObject({
      attempts: 0,
      source: { mode: "fixture", cached: true },
    });
    expect(transport).toHaveBeenCalledTimes(2);
  });
  it("reserves estimated token budgets before calling a route", async () => {
    const [base] = fixtureAdapters({ ...fixtureBudget, inputTokensPerMinute: 1 });
    const execute = vi.fn(async () => ({ ok: true as const, payload: output }));
    const route = { ...base!, prepare: () => ({ inputBound: 2, outputBound: 1, execute }) };
    expect(await build([route]).run(request())).toMatchObject({
      ok: false,
      reasons: ["quota"],
      attempts: 0,
    });
    expect(execute).not.toHaveBeenCalled();
  });
  it("handles a cancelled request without reserving quota", async () => {
    const c = new AbortController();
    c.abort();
    expect(await build().run(request(), ["transient", "success"], c.signal)).toMatchObject({
      ok: false,
      reasons: ["cancelled"],
      attempts: 0,
    });
    expect(db.connection.prepare("SELECT count(*) AS n FROM provider_usage").get()?.n).toBe(0);
  });
  it("excludes disabled, expired and paid models without falling back to fixture responses", async () => {
    const transport = vi.fn<typeof fetch>();
    await build().run(request());
    for (const env of [
      { ...liveEnv("groq"), AI_LIVE_ENABLED: "false" },
      liveEnv("groq", { expiresAt: new Date(time - 1).toISOString() }),
      liveEnv("openrouter", { model: "google/gemma-4-31b-it" }),
      { ...liveEnv("gemini"), GEMINI_API_KEY: "" },
    ])
      expect(
        await build([...fixtureAdapters(), ...loadLiveAdapters(env, transport)]).run(
          request(0, "live"),
        ),
      ).toMatchObject({ ok: false, attempts: 0, mode: "live", reasons: ["ineligible"] });
    expect(transport).not.toHaveBeenCalled();
    expect(() =>
      loadLiveAdapters({ ...liveEnv("groq"), AI_LIVE_ROUTES: "secret-canary" }, transport),
    ).toThrow("Invalid AI_LIVE_ROUTES settings");
  });
  it.each(["gemini", "groq", "openrouter"] as const)(
    "normalizes %s through a mocked fixed endpoint",
    async (provider) => {
      const transport = vi
        .fn<typeof fetch>()
        .mockImplementation(async () => sampleResponse(provider));
      const gateway = build(loadLiveAdapters(liveEnv(provider), transport));
      expect(await gateway.run(request(0, "live"))).toMatchObject({
        ok: true,
        attempts: 1,
        source: { mode: "live", provider, cached: false },
      });
      expect(transport).toHaveBeenCalledTimes(1);
      const [url, init] = transport.mock.calls[0]!;
      expect(String(url)).toMatch(
        /^https:\/\/(generativelanguage.googleapis.com|api.groq.com|openrouter.ai)\//,
      );
      expect(init?.redirect).toBe("error");
      const body = String(init?.body);
      expect(body).not.toContain("key-for-test");
      expect(body).not.toContain(request().correlationId);
      const wire = JSON.parse(body);
      if (provider === "openrouter") {
        expect(wire).toMatchObject({
          model: FREE_MODELS.openrouter,
          provider: { allow_fallbacks: false, max_price: { request: 0, prompt: 0, completion: 0 } },
        });
        expect(wire.models).toBeUndefined();
      }
    },
  );
  it("never calls Groq when the combined local input and output caps exceed the free limits", async () => {
    const transport = vi.fn<typeof fetch>();
    for (const budget of [
      { ...liveBudget, inputTokensPerMinute: 6001 },
      { ...liveBudget, inputTokensPerDay: 180_001 },
    ]) {
      const routes = loadLiveAdapters(liveEnv("groq", { budget }), transport);
      expect(await build(routes).run(request(0, "live"))).toMatchObject({
        ok: false,
        attempts: 0,
        reasons: ["ineligible"],
      });
    }
    expect(transport).not.toHaveBeenCalled();
  });
  it("fences invalid credentials durably and never returns an upstream error body", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response("Bearer synthetic-secret", { status: 401 }));
    const routes = loadLiveAdapters(liveEnv("groq"), transport);
    const first = await build(routes).run(request(0, "live"));
    expect(first).toMatchObject({ ok: false, reasons: ["authentication"], attempts: 1 });
    expect(await build(routes).run(request(1, "live"))).toMatchObject({
      ok: false,
      reasons: ["ineligible"],
      attempts: 0,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(first)).not.toContain("synthetic-secret");
  });
  it("fences a reported OpenRouter charge and never caches the response", async () => {
    const transport = vi.fn<typeof fetch>().mockImplementation(async () => {
      const reply = await sampleResponse("openrouter").json();
      return Response.json({ ...reply, usage: { ...reply.usage, cost: 0.01 } });
    });
    const gateway = build(loadLiveAdapters(liveEnv("openrouter"), transport));
    expect(await gateway.run(request(0, "live"))).toMatchObject({
      ok: false,
      attempts: 1,
      reasons: ["billing"],
    });
    expect(await gateway.run(request(0, "live"))).toMatchObject({
      ok: false,
      attempts: 0,
      reasons: ["ineligible"],
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(db.connection.prepare("SELECT count(*) AS n FROM analysis_cache").get()?.n).toBe(0);
  });
  it("rejects cross-request evidence IDs and oversize upstream responses", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () =>
        sampleResponse("groq", { ...output, evidenceIds: [randomUUID()] }),
      )
      .mockImplementationOnce(async () => new Response("x".repeat(17000)));
    const gateway = build(loadLiveAdapters(liveEnv("groq"), transport));
    expect(await gateway.run(request(0, "live"))).toMatchObject({
      ok: false,
      reasons: ["invalid_response"],
    });
    expect(await gateway.run(request(1, "live"))).toMatchObject({
      ok: false,
      reasons: ["invalid_response"],
    });
    expect(db.connection.prepare("SELECT count(*) AS n FROM analysis_cache").get()?.n).toBe(0);
  });
});
