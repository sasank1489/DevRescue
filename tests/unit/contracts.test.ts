import { describe, expect, it } from "vitest";
import { RecoveryChange, RecoveryConfig, IncidentState } from "@devrescue/contracts";
import { loadConfig } from "../../apps/api/src/config.js";
import { redact, matchesToken } from "../../apps/api/src/security.js";

const env = {
  OPERATOR_TOKEN: "synthetic-operator-token-for-tests",
  DEMO_TOKEN: "synthetic-demo-token-for-tests",
};
describe("foundation contracts", () => {
  it("requires separate operator and internal credentials", () => {
    expect(() => loadConfig({})).toThrow(/OPERATOR_TOKEN/);
    expect(() => loadConfig({ ...env, DEMO_TOKEN: env.OPERATOR_TOKEN })).toThrow(/DEMO_TOKEN/);
  });
  it("rejects nonlocal hosts and live mode", () => {
    expect(() => loadConfig({ ...env, API_HOST: "0.0.0.0" })).toThrow(/API_HOST/);
    expect(() => loadConfig({ ...env, AI_LIVE_ENABLED: "true" })).toThrow(/AI_LIVE_ENABLED/);
    expect(() => loadConfig({ ...env, WEB_ORIGIN: "http://127.0.0.1:3000/" })).toThrow(
      /WEB_ORIGIN/,
    );
  });
  it("rejects test runs using release storage", () => {
    expect(() => loadConfig({ ...env, NODE_ENV: "test" })).toThrow(/isolated database/);
    expect(() => loadConfig({ ...env, API_PORT: "3999" })).toThrow(/isolated database/);
  });
  it("limits typed config changes", () => {
    expect(
      RecoveryConfig.safeParse({ requestTimeoutMs: 750, readinessMode: "accepting" }).success,
    ).toBe(true);
    expect(RecoveryChange.safeParse({ field: "requestTimeoutMs", value: 2000 }).success).toBe(
      false,
    );
    expect(RecoveryChange.safeParse({ field: "readinessMode", value: "./script" }).success).toBe(
      false,
    );
    expect(IncidentState.safeParse("RECONCILIATION_REQUIRED").success).toBe(true);
  });
  it("redacts canaries and safely compares unequal byte strings", () => {
    expect(redact("Bearer probe-secret " + env.DEMO_TOKEN, [env.DEMO_TOKEN])).toBe(
      "Bearer [REDACTED] [REDACTED]",
    );
    expect(matchesToken("ü", "a")).toBe(false);
  });
});
