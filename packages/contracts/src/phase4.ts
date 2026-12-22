import { z } from "zod";

export const FixtureScenario = z.enum(["SCN-01", "SCN-02", "SCN-03"]);
export const FixtureOutcome = z.enum(["success", "timeout", "rate_limit", "transient", "invalid"]);
export const ProbeCode = z.enum([
  "OK",
  "REQUEST_TIMEOUT",
  "READINESS_MISCONFIGURED",
  "RUNTIME_UNAVAILABLE",
  "LIVE_REGRESSION",
]);
export const ProbeOutcome = z.enum([
  "healthy",
  "target_failure",
  "network",
  "timeout",
  "invalid",
  "engine",
]);
export type ProbeOutcome = z.infer<typeof ProbeOutcome>;
export const ProbeLeg = z.enum(["request", "ready", "regression"]);
export type ProbeLeg = z.infer<typeof ProbeLeg>;
const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const ProbeSample = z.strictObject({
  startedAt: counter,
  outcome: ProbeOutcome,
  legs: z
    .array(
      z.strictObject({
        leg: ProbeLeg,
        outcome: ProbeOutcome,
        code: ProbeCode.nullable(),
        elapsedMs: counter,
        observedRevision: counter.nullable(),
      }),
    )
    .min(1)
    .max(3),
  failures: counter,
  successes: counter,
});
export type ProbeSample = z.infer<typeof ProbeSample>;
export const GatewayRequest = z.strictObject({
  mode: z.enum(["fixture", "live"]),
  correlationId: z.uuid(),
  schemaVersion: z.literal(1),
  promptVersion: z.literal(1),
  configRevision: counter,
  epoch: counter,
  evidence: z
    .array(z.strictObject({ id: z.uuid(), code: ProbeCode, outcome: ProbeOutcome }))
    .min(1)
    .max(20)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
});
export type GatewayRequest = z.infer<typeof GatewayRequest>;
export const GatewayOutput = z.strictObject({
  status: z.literal("accepted"),
  evidenceIds: z
    .array(z.uuid())
    .min(1)
    .max(5)
    .refine((ids) => new Set(ids).size === ids.length),
});
export type GatewayOutput = z.infer<typeof GatewayOutput>;
