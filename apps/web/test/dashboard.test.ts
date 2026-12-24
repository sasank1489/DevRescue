import { describe, expect, it, vi } from "vitest";
import { apiOrigin, makeClient } from "../lib/api";
import { canDecide, probePoints } from "../lib/presentation";
import { Demo, Detail, Meta, Probe } from "../lib/schema";

const requestId = "80c01582-b4db-4df2-8a65-904d5cd152a6";
const send = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ data, requestId }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const meta = { name: "DevRescue", version: "test" };
const demo = {
  epoch: 1,
  configRevision: 2,
  scenario: "SCN-01" as const,
  serviceId: requestId,
  actionsAllowed: [],
  status: "unhealthy" as const,
};
const date = "2026-12-22T00:00:00.000Z";
const digest = "a".repeat(64);
const detail = Detail.parse({
  snapshotSeq: 15,
  incident: {
    id: requestId,
    serviceId: requestId,
    fixtureEpoch: 1,
    state: "AWAITING_APPROVAL",
    version: 3,
    openedAt: date,
    closedAt: null,
    scenarioProvenance: "synthetic_demo",
    targetRevision: 2,
    latestAnalysis: null,
    decision: null,
    recovery: null,
    actionsAllowed: ["approve", "reject"],
    proposal: {
      id: requestId,
      analysisId: requestId,
      expectedRevision: 2,
      epoch: 1,
      digest,
      field: "requestTimeoutMs",
      before: 100,
      after: 750,
      explanation: "Fixture",
      expectedImprovement: "Request succeeds",
      risks: ["Slower requests"],
      source: { provider: "fixture-a", model: "script-v1", mode: "fixture", cached: false },
    },
    validation: {
      id: requestId,
      revision: 2,
      manifestDigest: digest,
      image: "local",
      checkVersion: "checks-v1",
      status: "passed",
      cleanup: "clean",
      outcomes: {
        engine: "docker",
        exitCode: 0,
        report: {
          jobId: requestId,
          manifestDigest: digest,
          baseline: { code: "REQUEST_TIMEOUT", elapsedMs: 100 },
          candidate: { code: "OK", elapsedMs: 400 },
          regression: { code: "OK", elapsedMs: 0 },
        },
      },
    },
  },
}).incident;

describe("dashboard API", () => {
  it("only sends cloud credentials to relative same-origin API paths", async () => {
    const sendRequest = vi.fn<typeof fetch>(async () => send(meta));
    const client = makeClient("synthetic-operator-token-only", undefined, sendRequest, "");
    await expect(client.get("/meta", Meta)).resolves.toEqual(meta);
    expect(sendRequest).toHaveBeenCalledWith(
      "/api/v1/meta",
      expect.objectContaining({ redirect: "error" }),
    );
    await expect(client.get("//foreign.test", Meta)).rejects.toThrow("Invalid local API path");
    expect(sendRequest).toHaveBeenCalledTimes(1);
  });
  it("uses loopback, bearer authentication, no redirects and no stored credentials", async () => {
    const sendRequest = vi.fn<typeof fetch>(async () => send(meta));
    const api = makeClient(
      "synthetic-operator-token-only",
      undefined,
      sendRequest,
      apiOrigin("3001"),
    );
    await expect(api.get("/meta", Meta)).resolves.toEqual(meta);
    expect(sendRequest).toHaveBeenCalledWith(
      "http://127.0.0.1:3001/api/v1/meta",
      expect.objectContaining({
        headers: { Authorization: "Bearer synthetic-operator-token-only" },
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
      }),
    );
    await expect(api.get("//example.com", Meta)).rejects.toThrow("Invalid local API path");
    expect(() => makeClient("token", undefined, sendRequest, "http://example.com:3001")).toThrow();
  });
  it("rejects invalid envelopes and signals unauthorized sessions", async () => {
    const sendRequest = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(send({ name: "bad" }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: "UNAUTHENTICATED", message: "secret diagnostic", retryable: false },
            requestId,
          }),
          {
            status: 401,
            headers: { "Content-Type": "application/json" },
          },
        ),
      );
    const reset = vi.fn();
    const api = makeClient(
      "synthetic-operator-token-only",
      undefined,
      sendRequest,
      undefined,
      reset,
    );
    await expect(api.get("/meta", Meta)).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(api.get("/meta", Meta)).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    expect(reset).toHaveBeenCalledOnce();
  });
  it("prevents duplicate in-flight mutations and preserves the idempotency key", async () => {
    let complete: (response: Response) => void = () => {};
    const sendRequest = vi.fn<typeof fetch>(
      async () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const api = makeClient("synthetic-operator-token-only", undefined, sendRequest);
    const first = api.post("/demo/reset", { epoch: 1 }, Meta, requestId);
    await expect(api.post("/demo/reset", { epoch: 1 }, Meta, requestId)).rejects.toMatchObject({
      code: "REQUEST_PENDING",
    });
    complete(send(meta));
    await expect(first).resolves.toEqual(meta);
    expect(sendRequest).toHaveBeenCalledOnce();
    expect(sendRequest.mock.calls[0]?.[1]?.headers).toMatchObject({ "Idempotency-Key": requestId });
  });
  it("reports ambiguous mutations without automatically retrying", async () => {
    const sendRequest = vi.fn<typeof fetch>(async () => {
      throw new Error("local connection closed");
    });
    const api = makeClient("synthetic-operator-token-only", undefined, sendRequest);
    await expect(api.post("/demo/reset", { epoch: 2 }, Meta, requestId)).rejects.toMatchObject({
      code: "UNKNOWN_OUTCOME",
    });
    expect(sendRequest).toHaveBeenCalledOnce();
  });
  it("validates simulation receipts while projecting only dashboard fields", () => {
    expect(
      Demo.parse({ ...demo, config: { requestTimeoutMs: 100, readinessMode: "accepting" } }),
    ).toEqual(demo);
  });
});

describe("dashboard workflow presentation", () => {
  it("requires an exact, current passed Docker check before presenting approval", () => {
    expect(canDecide(detail, demo, "approve")).toBe(true);
    expect(canDecide(detail, { ...demo, configRevision: 3 }, "approve")).toBe(false);
    expect(canDecide(detail, demo, "reject")).toBe(true);
    expect(
      canDecide(
        { ...detail, validation: { ...detail.validation!, status: "failed" } },
        demo,
        "approve",
      ),
    ).toBe(false);
    expect(
      canDecide(
        { ...detail, validation: { ...detail.validation!, cleanup: "unresolved" } },
        demo,
        "approve",
      ),
    ).toBe(false);
    expect(canDecide({ ...detail, state: "APPLYING" }, demo, "approve")).toBe(false);
  });
  it("bounds probe displays and preserves missing data and measured zero", () => {
    const sample = Probe.parse({
      id: requestId,
      correlationId: requestId,
      observedAt: date,
      fixtureEpoch: 1,
      revision: 2,
      kind: "probe",
      payload: {
        startedAt: 1,
        outcome: "healthy",
        failures: 0,
        successes: 1,
        legs: [
          { leg: "request", outcome: "healthy", code: "OK", elapsedMs: 0, observedRevision: 2 },
        ],
      },
    });
    const point = probePoints(Array.from({ length: 30 }, () => sample));
    expect(point).toHaveLength(24);
    expect(point[0]).toMatchObject({ request: 0, ready: null });
  });
});
