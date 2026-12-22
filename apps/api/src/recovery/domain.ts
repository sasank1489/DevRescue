import {
  DEMO_ID,
  DiagnosisOutput,
  DiagnosisRequest,
  FixtureScenario,
  IncidentState,
  ProbeCode,
  ProbeSample,
  RecoveryChange,
  RecoveryConfig,
  ValidationManifest,
  ValidationReport,
} from "@devrescue/contracts";
import type { z, FaultFamily, RuntimeSnapshot } from "@devrescue/contracts";
import type { Database } from "../db/database.js";
import { audit } from "../events.js";
import { HttpError, redact } from "../security.js";
import { digest } from "./sandbox.js";
import type { SandboxResult } from "./sandbox.js";

export const expectedCode = {
  request_timeout: "REQUEST_TIMEOUT",
  readiness: "READINESS_MISCONFIGURED",
} as const;
export const diagnosingFrom = new Set<IncidentState>([
  "DETECTED",
  "AI_UNAVAILABLE",
  "REJECTED",
  "VALIDATION_FAILED",
  "ROLLBACK_COMPLETE",
]);
export const resettable = new Set<IncidentState>([
  "DETECTED",
  "AI_UNAVAILABLE",
  "PROPOSED",
  "VALIDATION_FAILED",
  "AWAITING_APPROVAL",
  "REJECTED",
  "ROLLBACK_COMPLETE",
]);
export const interruptedRecoveryStates = [
  "APPROVED",
  "APPLYING",
  "VERIFYING_LIVE",
  "ROLLING_BACK",
  "VERIFYING_ROLLBACK",
] as const;

const transitions: Partial<Record<IncidentState, readonly IncidentState[]>> = {
  DETECTED: ["DIAGNOSING"],
  DIAGNOSING: ["PROPOSED", "AI_UNAVAILABLE"],
  AI_UNAVAILABLE: ["DIAGNOSING"],
  PROPOSED: ["VALIDATING"],
  VALIDATING: ["VALIDATION_FAILED", "AWAITING_APPROVAL"],
  VALIDATION_FAILED: ["VALIDATING", "DIAGNOSING"],
  AWAITING_APPROVAL: ["APPROVED", "REJECTED", "VALIDATION_FAILED"],
  REJECTED: ["DIAGNOSING"],
  APPROVED: ["APPLYING", "VALIDATION_FAILED", "RECONCILIATION_REQUIRED"],
  APPLYING: ["VERIFYING_LIVE", "RECONCILIATION_REQUIRED"],
  VERIFYING_LIVE: ["RECOVERED", "ROLLING_BACK", "RECONCILIATION_REQUIRED"],
  ROLLING_BACK: ["VERIFYING_ROLLBACK", "RECONCILIATION_REQUIRED"],
  VERIFYING_ROLLBACK: ["ROLLBACK_COMPLETE", "RECONCILIATION_REQUIRED"],
  RECONCILIATION_REQUIRED: ["ROLLING_BACK", "VERIFYING_ROLLBACK"],
  ROLLBACK_COMPLETE: ["DIAGNOSING"],
};

export function incident(db: Database, id: string) {
  const row = db.connection
    .prepare("SELECT * FROM incidents WHERE id=? AND service_id=?")
    .get(id, DEMO_ID);
  if (!row) throw new HttpError(404, "NOT_FOUND", "Incident not found");
  return {
    id,
    epoch: Number(row.epoch),
    version: Number(row.state_version),
    state: IncidentState.parse(row.state),
    analysis: typeof row.active_analysis_id === "string" ? row.active_analysis_id : null,
    proposal: typeof row.active_proposal_id === "string" ? row.active_proposal_id : null,
    validation: typeof row.active_validation_id === "string" ? row.active_validation_id : null,
    recovery: typeof row.active_recovery_id === "string" ? row.active_recovery_id : null,
  };
}
export type Case = ReturnType<typeof incident>;

export function requireVersion(current: Case, version: number) {
  if (current.version !== version)
    throw new HttpError(409, "STALE_VERSION", "Incident version changed");
}
export function advance(
  db: Database,
  current: Case,
  next: IncidentState,
  type: string,
  summary: string,
  at: number,
  operationId?: string,
  details?: Record<string, unknown>,
  source = "workflow",
) {
  if (!transitions[current.state]?.includes(next))
    throw new HttpError(409, "INVALID_TRANSITION", "Incident transition is not permitted");
  const changed = db.connection
    .prepare(
      "UPDATE incidents SET state=?,state_version=state_version+1,closed_at=? WHERE id=? AND state=? AND state_version=?",
    )
    .run(next, next === "RECOVERED" ? at : null, current.id, current.state, current.version);
  if (changed.changes !== 1) throw new HttpError(409, "STALE_VERSION", "Incident version changed");
  return {
    ...audit(db, type, {
      topic: "incident.changed",
      incidentId: current.id,
      source,
      at,
      operationId,
      summary,
      details,
      actor: source === "operator" ? "local_operator" : undefined,
    }),
    state: next,
    version: current.version + 1,
  };
}

export function snapshotEvidence(
  db: Database,
  current: Case,
  mode: DiagnosisRequest["mode"],
  correlationId: string,
) {
  const snapshot = db.snapshot();
  if (snapshot.epoch !== current.epoch || snapshot.scenario === "healthy")
    throw new HttpError(409, "STALE_TARGET", "Incident fixture is no longer current");
  const rows = db.connection
    .prepare(
      "SELECT id,kind,payload,observed_at FROM evidence WHERE incident_id=? AND service_id=? AND epoch=? AND revision=? ORDER BY observed_at DESC,id DESC LIMIT 20",
    )
    .all(current.id, DEMO_ID, snapshot.epoch, snapshot.configRevision);
  const evidence: DiagnosisRequest["evidence"] = [];
  let fault: FaultFamily | undefined;
  for (const row of rows) {
    const raw = JSON.parse(String(row.payload));
    const item = {
      id: String(row.id),
      observedAt: new Date(Number(row.observed_at)).toISOString(),
    };
    if (row.kind === "probe") {
      const sample = ProbeSample.safeParse(raw);
      if (!sample.success) continue;
      const failure = sample.data.legs.find(
        (leg) =>
          leg.outcome === "target_failure" &&
          leg.observedRevision === snapshot.configRevision &&
          (leg.code === expectedCode.request_timeout || leg.code === expectedCode.readiness),
      );
      if (failure?.code) {
        fault ??= failure.code === expectedCode.readiness ? "readiness" : "request_timeout";
        evidence.push({
          ...item,
          kind: "probe",
          code: failure.code,
          outcome: "target_failure",
          elapsedMs: failure.elapsedMs,
        });
      } else if (sample.data.outcome === "healthy") {
        evidence.push({
          ...item,
          kind: "probe",
          code: "OK",
          outcome: "healthy",
          elapsedMs: Math.max(...sample.data.legs.map((leg) => leg.elapsedMs)),
        });
      }
    } else {
      const code = ProbeCode.safeParse(raw.code);
      if (
        code.success &&
        (code.data === expectedCode.request_timeout || code.data === expectedCode.readiness)
      )
        evidence.push({
          ...item,
          kind: "log",
          code: code.data,
          outcome: "target_failure",
          elapsedMs: null,
        });
    }
  }
  if (!fault)
    throw new HttpError(409, "INVALID_TRANSITION", "No current qualifying failure evidence");
  const history = db.connection
    .prepare(
      "SELECT state,closed_at FROM incidents WHERE service_id=? AND closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 3",
    )
    .all(DEMO_ID)
    .map((row) => ({
      state: row.state,
      occurredAt: new Date(Number(row.closed_at)).toISOString(),
    }));
  return DiagnosisRequest.parse({
    mode,
    correlationId,
    schemaVersion: 2,
    promptVersion: 2,
    incidentId: current.id,
    fault,
    config: snapshot.config,
    epoch: snapshot.epoch,
    configRevision: snapshot.configRevision,
    fixtureScenario: mode === "fixture" ? snapshot.scenario : undefined,
    evidence,
    history,
  });
}

export function validateDiagnosis(
  request: DiagnosisRequest,
  value: unknown,
  secrets: readonly string[],
) {
  const parsed = DiagnosisOutput.safeParse(value);
  if (!parsed.success) return;
  const { evidenceIds, change } = parsed.data;
  if (
    !evidenceIds.every((id) => request.evidence.some((item) => item.id === id)) ||
    !request.evidence.some(
      (item) =>
        evidenceIds.includes(item.id) &&
        item.kind === "probe" &&
        item.outcome === "target_failure" &&
        item.code === expectedCode[request.fault],
    )
  )
    return;
  const readiness = request.fault === "readiness";
  if (
    readiness
      ? parsed.data.component !== "readiness_probe" ||
        change.field !== "readinessMode" ||
        change.value !== "accepting"
      : parsed.data.component !== "synthetic_dependency" ||
        change.field !== "requestTimeoutMs" ||
        change.value <= request.config.requestTimeoutMs
  )
    return;
  if (request.config[change.field] === change.value) return;
  // Free-form text never enters a command or manifest. Redact before gateway caching or persistence.
  const clean = (value: string) => redact(value, secrets);
  const safe = DiagnosisOutput.safeParse({
    ...parsed.data,
    probableCause: clean(parsed.data.probableCause),
    explanation: clean(parsed.data.explanation),
    uncertainty: clean(parsed.data.uncertainty),
    investigation: clean(parsed.data.investigation),
    expectedImprovement: clean(parsed.data.expectedImprovement),
    alternatives: parsed.data.alternatives.map(clean),
    risks: parsed.data.risks.map(clean),
  });
  return safe.success ? safe.data : undefined;
}

export function sameConfig(a: RecoveryConfig, b: RecoveryConfig) {
  return a.requestTimeoutMs === b.requestTimeoutMs && a.readinessMode === b.readinessMode;
}
export function candidateDigest(
  id: string,
  analysis: string,
  incidentId: string,
  epoch: number,
  revision: number,
  before: RecoveryConfig,
  after: RecoveryConfig,
  sources: string[],
) {
  return digest(
    JSON.stringify([
      id,
      analysis,
      incidentId,
      epoch,
      revision,
      RecoveryConfig.parse(before),
      RecoveryConfig.parse(after),
      sources,
    ]),
  );
}
export function candidate(db: Database, current: Case, id: string) {
  const row = db.connection
    .prepare(
      "SELECT p.*,a.result,a.evidence_ids,a.provenance,a.incident_id,a.outcome FROM proposals p JOIN analyses a ON a.id=p.analysis_id WHERE p.id=? AND a.incident_id=?",
    )
    .get(id, current.id);
  if (!row || row.outcome !== "valid") throw new HttpError(404, "NOT_FOUND", "Proposal not found");
  const result = JSON.parse(String(row.result)) as {
    fault: FaultFamily;
    diagnosis: DiagnosisOutput;
    scenario: z.infer<typeof FixtureScenario>;
  };
  const diagnosis = DiagnosisOutput.parse(result.diagnosis);
  const before = RecoveryConfig.parse(JSON.parse(String(row.baseline_config)));
  const after = RecoveryConfig.parse(JSON.parse(String(row.candidate_config)));
  const field = RecoveryChange.parse({
    field: row.field,
    value: JSON.parse(String(row.after)),
  }).field;
  const scenario = FixtureScenario.parse(result.scenario);
  const expectedField =
    result.fault === "request_timeout"
      ? "requestTimeoutMs"
      : result.fault === "readiness"
        ? "readinessMode"
        : null;
  const validChange =
    field === expectedField &&
    diagnosis.change.field === field &&
    diagnosis.change.value === after[field] &&
    before[field] !== after[field] &&
    before[field] === JSON.parse(String(row.before)) &&
    sameConfig(RecoveryConfig.parse({ ...before, [field]: diagnosis.change.value }), after) &&
    (field === "requestTimeoutMs"
      ? after.requestTimeoutMs > before.requestTimeoutMs
      : after.readinessMode === "accepting");
  const epoch = Number(row.epoch),
    revision = Number(row.base_revision),
    analysis = String(row.analysis_id);
  const snapshotIds: unknown = JSON.parse(String(row.evidence_ids));
  if (
    !validChange ||
    !Array.isArray(snapshotIds) ||
    !diagnosis.evidenceIds.every((id) => snapshotIds.includes(id)) ||
    candidateDigest(
      id,
      analysis,
      current.id,
      epoch,
      revision,
      before,
      after,
      diagnosis.evidenceIds,
    ) !== row.candidate_digest
  )
    throw new HttpError(409, "INVALID_TRANSITION", "Candidate identity or evidence did not verify");
  return {
    id,
    analysis,
    diagnosis,
    before,
    after,
    epoch,
    revision,
    scenario,
    field,
    fault: result.fault,
    digest: String(row.candidate_digest),
    source: JSON.parse(String(row.provenance)),
  };
}
export type Candidate = ReturnType<typeof candidate>;

export function currentCandidate(db: Database, current: Case, id: string) {
  const item = candidate(db, current, id);
  const snapshot = db.snapshot();
  if (
    current.proposal !== id ||
    current.analysis !== item.analysis ||
    current.epoch !== item.epoch ||
    !matches(snapshot, item, item.revision, item.before)
  )
    throw new HttpError(
      409,
      "STALE_TARGET",
      "Candidate is no longer bound to the live configuration",
    );
  const rows = db.connection.prepare(
    "SELECT id FROM evidence WHERE incident_id=? AND service_id=? AND epoch=? AND revision=? AND id=?",
  );
  if (
    !item.diagnosis.evidenceIds.every((id) =>
      rows.get(current.id, DEMO_ID, item.epoch, item.revision, id),
    )
  )
    throw new HttpError(409, "INVALID_TRANSITION", "Candidate evidence is incomplete");
  return item;
}

export function matches(
  snapshot: RuntimeSnapshot,
  item: Candidate,
  revision: number,
  config: RecoveryConfig,
) {
  return (
    snapshot.epoch === item.epoch &&
    snapshot.scenario === item.scenario &&
    snapshot.configRevision === revision &&
    sameConfig(snapshot.config, config)
  );
}
export function manifest(item: Candidate, jobId: string, image: string) {
  return ValidationManifest.parse({
    jobId,
    proposalId: item.id,
    serviceId: DEMO_ID,
    epoch: item.epoch,
    revision: item.revision,
    fault: item.fault,
    scenario: item.scenario,
    before: item.before,
    after: item.after,
    candidateDigest: item.digest,
    image,
    checkVersion: "checks-v1",
    fixtureVersion: "demo-v1",
  });
}
export function checkResult(input: ValidationManifest, result: SandboxResult) {
  const report = ValidationReport.safeParse(result.report);
  if (result.cleanup !== "clean") return { reason: "cleanup_unresolved", report: null };
  if (result.status !== "complete" || result.exitCode !== 0)
    return { reason: result.status === "complete" ? "nonzero_exit" : result.status, report: null };
  if (
    !report.success ||
    report.data.jobId !== input.jobId ||
    report.data.manifestDigest !== digest(JSON.stringify(input))
  )
    return { reason: "invalid_output", report: null };
  const value = report.data;
  const reason =
    value.baseline.code !== expectedCode[input.fault]
      ? "baseline_not_reproduced"
      : value.candidate.code !== "OK"
        ? "candidate_failed"
        : value.regression.code !== "OK"
          ? "regression_failed"
          : null;
  return { reason, report: value };
}
