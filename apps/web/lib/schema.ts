import {
  AuditEvent,
  DiagnosisOutput,
  Digest,
  FixtureOutcome,
  GatewayOutput,
  HealthStatus,
  IncidentState,
  ProbeCode,
  ProbeSample,
  Revision,
  RuntimeSnapshot,
  StructuredLog,
  ValidationReport,
  z,
} from "@devrescue/contracts";

const id = z.uuid();
const text = z.string().max(1024);
const time = z.iso.datetime();
const mode = z.enum(["fixture", "live"]);
const provenance = z.object({ mode, provider: text, model: text, cached: z.boolean() });
const reasons = z.array(text).max(30);
export const Meta = z.object({
  name: text,
  version: text,
  sandboxConfigured: z.boolean().optional(),
  liveDiagnosisAllowed: z.boolean().optional(),
});
export const Demo = z.object({
  ...RuntimeSnapshot.pick({ epoch: true, configRevision: true, scenario: true }).shape,
  serviceId: id,
  status: HealthStatus,
  actionsAllowed: z.array(z.enum(["activate", "reset"])).max(2),
});
const incident = z.object({
  id,
  serviceId: id,
  fixtureEpoch: Revision,
  state: IncidentState,
  version: Revision,
  openedAt: time,
  closedAt: time.nullable(),
  scenarioProvenance: z.literal("synthetic_demo"),
  latestActivityAt: time.optional(),
  detectedRevision: Revision.nullable().optional(),
  evidenceSummary: z
    .array(z.object({ kind: z.enum(["probe", "log"]), count: Revision }))
    .max(2)
    .optional(),
});
const baseEvidence = z.object({
  id,
  observedAt: time,
  fixtureEpoch: Revision,
  revision: Revision,
  correlationId: id,
});
export const Probe = baseEvidence.extend({ kind: z.literal("probe"), payload: ProbeSample });
const log = baseEvidence.extend({
  kind: z.literal("log"),
  payload: StructuredLog.pick({ severity: true, message: true }).extend({ code: ProbeCode }),
});
const cursor = z.string().max(160).nullable();
const seq = { snapshotSeq: Revision };
export const Incidents = z.object({ items: z.array(incident).max(50), nextCursor: cursor, ...seq });
export const Probes = z.object({ items: z.array(Probe).max(50), nextCursor: cursor, ...seq });
export const Monitor = z.object({
  serviceId: id,
  intervalMs: Revision,
  deadlineMs: Revision,
  status: z.enum(["current", "awaiting_sample"]),
  latest: Probe.nullable(),
  ...seq,
});
export const Evidence = z.object({
  items: z.array(z.discriminatedUnion("kind", [Probe, log])).max(100),
  nextCursor: cursor,
});
export const Timeline = z.object({
  items: z.array(AuditEvent.omit({ incidentId: true })).max(100),
  nextAfterSeq: Revision.nullable(),
  ...seq,
});
const proposalBase = z.object({
  id,
  analysisId: id,
  expectedRevision: Revision,
  epoch: Revision,
  digest: Digest,
  explanation: text,
  expectedImprovement: text,
  risks: z.array(text).max(3),
  source: provenance,
});
const readiness = RuntimeSnapshot.shape.config.shape.readinessMode;
const timeout = RuntimeSnapshot.shape.config.shape.requestTimeoutMs;
const proposal = z.discriminatedUnion("field", [
  proposalBase.extend({ field: z.literal("requestTimeoutMs"), before: timeout, after: timeout }),
  proposalBase.extend({ field: z.literal("readinessMode"), before: readiness, after: readiness }),
]);
const analysis = z.object({
  id,
  mode,
  outcome: z.enum(["running", "valid", "unavailable", "interrupted"]),
  baselineRevision: Revision,
  provenance: provenance.partial().extend({ mode }),
  result: z
    .union([
      z.object({ diagnosis: DiagnosisOutput, attempts: Revision }),
      z.object({ reason: text, reasons: reasons.optional() }),
    ])
    .nullable(),
});
const validation = z.object({
  id,
  revision: Revision,
  manifestDigest: Digest,
  image: text,
  checkVersion: text,
  status: z.enum(["queued", "running", "passed", "failed", "interrupted"]),
  cleanup: z.enum(["pending", "clean", "unresolved"]),
  startedAt: Revision.optional(),
  finishedAt: Revision.nullable().optional(),
  outcomes: z
    .object({
      engine: z.enum(["docker", "mock"]).optional(),
      reason: text.nullable().optional(),
      report: ValidationReport.nullable().optional(),
      exitCode: z.number().int().nullable().optional(),
      limits: z
        .object({ memoryBytes: Revision, nanoCpus: Revision, pids: Revision })
        .nullable()
        .optional(),
    })
    .nullable(),
});
const rollback = z.object({
  restoredRevision: Revision.nullable(),
  configOutcome: text,
  healthOutcome: text,
  reason: text.nullable(),
});
const recovery = z.object({
  id,
  step: IncidentState,
  priorRevision: Revision,
  appliedRevision: Revision.nullable(),
  appliedAt: Revision.nullable(),
  deadline: Revision.nullable(),
  result: z
    .object({
      ids: z.array(id).max(20).optional(),
      streak: Revision.optional(),
      failures: Revision.optional(),
      health: text.optional(),
      reason: text.optional(),
    })
    .nullable(),
  rollback: rollback.nullable(),
});
export const Detail = z.object({
  incident: incident.extend({
    targetRevision: Revision,
    latestAnalysis: analysis.nullable(),
    proposal: proposal.nullable(),
    validation: validation.nullable(),
    decision: z
      .object({ id, decision: z.enum(["approve", "reject"]), createdAt: Revision })
      .nullable(),
    recovery: recovery.nullable(),
    actionsAllowed: z.array(text).max(10),
  }),
  ...seq,
});
const budget = z.object({
  requestsPerMinute: Revision,
  requestsPerDay: Revision,
  inputTokensPerMinute: Revision,
  inputTokensPerDay: Revision,
  outputTokensPerMinute: Revision,
  outputTokensPerDay: Revision,
});
export const Providers = z.object({
  items: z
    .array(
      z.object({
        mode,
        provider: text,
        model: text,
        eligible: z.boolean(),
        blocked: z.boolean(),
        circuit: text,
        openUntil: time.nullable(),
        rateLimitedUntil: time.nullable(),
        lastOutcome: text.nullable(),
        budget: budget.optional(),
      }),
    )
    .max(10),
  ...seq,
});
export const Usage = z.object({
  items: z
    .array(
      z.object({
        provider: text,
        model: text.nullable(),
        mode: mode.nullable(),
        startedAt: time,
        requests: Revision,
        inputTokens: Revision,
        outputTokens: Revision,
        reportedInputTokens: Revision.nullable(),
        reportedOutputTokens: Revision.nullable(),
        outcome: text,
      }),
    )
    .max(100),
  ...seq,
});
export const FixtureCheck = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    output: GatewayOutput,
    source: provenance,
    attempts: Revision,
    correlationId: id,
  }),
  z.object({
    ok: z.literal(false),
    code: z.literal("AI_UNAVAILABLE"),
    mode: z.literal("fixture"),
    attempts: Revision,
    reasons,
    correlationId: id,
  }),
]);
export const FixtureScript = z.tuple([FixtureOutcome, FixtureOutcome]);
export const Receipt = z.object({
  operationId: id,
  incidentId: id,
  state: IncidentState,
  version: Revision,
});
export const ChangeNotice = z.object({ seq: Revision, changedAt: time });
export const IncidentNotice = ChangeNotice.extend({
  incidentId: id.nullable(),
  state: IncidentState.nullable(),
  version: Revision.nullable(),
  kind: text.optional(),
});
export type Incident = z.infer<typeof incident>;
export type IncidentDetail = z.infer<typeof Detail>["incident"];
export type Probe = z.infer<typeof Probe>;
export type Demo = z.infer<typeof Demo>;
export type Timeline = z.infer<typeof Timeline>;
export type Evidence = z.infer<typeof Evidence>;
