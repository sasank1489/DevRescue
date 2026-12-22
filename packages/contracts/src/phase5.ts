import { z } from "zod";
import { RecoveryChange, RecoveryConfig } from "./configuration.js";
import {
  FixtureScenario,
  GatewayRequest,
  GatewayOutput,
  ProbeCode,
  ProbeOutcome,
} from "./phase4.js";

export const FaultFamily = z.enum(["request_timeout", "readiness"]);
export type FaultFamily = z.infer<typeof FaultFamily>;
const safeText = z
  .string()
  .min(1)
  .max(360)
  .regex(/^[^<>\r\n]+$/u)
  .refine((value) => Array.from(value).every((character) => character.charCodeAt(0) >= 32))
  .refine(
    (value) =>
      !/```|\b(?:powershell|cmd\.exe|sudo|curl|sh\s+-c|npm\s+install)\b|https?:\/\/|[a-z]:\\/i.test(
        value,
      ),
  );
const counter = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const evidence = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["probe", "log"]),
  code: ProbeCode,
  outcome: ProbeOutcome,
  elapsedMs: counter.nullable(),
  observedAt: z.iso.datetime(),
});
export const DiagnosisRequest = GatewayRequest.extend({
  schemaVersion: z.literal(2),
  promptVersion: z.literal(2),
  incidentId: z.uuid(),
  fault: FaultFamily,
  config: RecoveryConfig,
  fixtureScenario: FixtureScenario.optional(),
  evidence: z
    .array(evidence)
    .min(1)
    .max(20)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
  history: z
    .array(
      z.strictObject({
        state: z.enum(["RECOVERED", "CLOSED_BY_RESET"]),
        occurredAt: z.iso.datetime(),
      }),
    )
    .max(3),
}).superRefine((value, ctx) => {
  if ((value.mode === "fixture") !== Boolean(value.fixtureScenario))
    ctx.addIssue({
      code: "custom",
      message: "Fixture selector must be explicit and is fixture-only",
    });
});
export type DiagnosisRequest = z.infer<typeof DiagnosisRequest>;
export const DiagnosisOutput = z.strictObject({
  probableCause: safeText,
  explanation: safeText,
  evidenceIds: GatewayOutput.shape.evidenceIds,
  uncertainty: safeText,
  alternatives: z.array(safeText).max(3),
  component: z.enum(["synthetic_dependency", "readiness_probe"]),
  investigation: safeText,
  change: RecoveryChange,
  expectedImprovement: safeText,
  risks: z.array(safeText).min(1).max(3),
});
export type DiagnosisOutput = z.infer<typeof DiagnosisOutput>;
export const Digest = z.string().regex(/^[a-f0-9]{64}$/);
export const LocalImage = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const ValidationManifest = z.strictObject({
  jobId: z.uuid(),
  proposalId: z.uuid(),
  serviceId: z.uuid(),
  epoch: counter,
  revision: counter,
  fault: FaultFamily,
  scenario: FixtureScenario,
  before: RecoveryConfig,
  after: RecoveryConfig,
  candidateDigest: Digest,
  image: LocalImage,
  checkVersion: z.literal("checks-v1"),
  fixtureVersion: z.literal("demo-v1"),
});
export type ValidationManifest = z.infer<typeof ValidationManifest>;
const check = z.strictObject({ code: ProbeCode, elapsedMs: z.number().int().min(0).max(60_000) });
export const ValidationReport = z.strictObject({
  jobId: z.uuid(),
  manifestDigest: Digest,
  baseline: check,
  candidate: check,
  regression: check,
});
export type ValidationReport = z.infer<typeof ValidationReport>;
