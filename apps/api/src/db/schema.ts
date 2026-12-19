import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { IncidentState } from "@devrescue/contracts";

const id = () => text("id").primaryKey().notNull();
const timestamp = (name: string) => integer(name).notNull();
const json = (name: string) => text(name, { mode: "json" }).notNull();
const revision = (name: string) => integer(name).notNull();
const mode = () => text("mode", { enum: ["fixture", "live"] }).notNull();

export const demoService = sqliteTable(
  "demo_service",
  {
    id: id(),
    targetKey: text("target_key").notNull().unique(),
    fixtureEpoch: revision("fixture_epoch"),
    configRevision: revision("config_revision"),
    scenario: text("scenario", { enum: ["healthy", "SCN-01", "SCN-02", "SCN-03"] }).notNull(),
    requestTimeoutMs: integer("request_timeout_ms").notNull(),
    readinessMode: text("readiness_mode", { enum: ["accepting", "misconfigured"] }).notNull(),
    updatedAt: timestamp("updated_at"),
  },
  (t) => [
    check("demo_target", sql`${t.targetKey} = 'demo'`),
    check("demo_revision", sql`${t.configRevision} >= 0 AND ${t.fixtureEpoch} >= 0`),
    check(
      "demo_config",
      sql`${t.requestTimeoutMs} BETWEEN 25 AND 1250 AND ${t.readinessMode} IN ('accepting','misconfigured') AND ${t.scenario} IN ('healthy','SCN-01','SCN-02','SCN-03')`,
    ),
  ],
);

export const incidents = sqliteTable(
  "incidents",
  {
    id: id(),
    serviceId: text("service_id")
      .notNull()
      .references(() => demoService.id),
    epoch: revision("epoch"),
    state: text("state").$type<IncidentState>().notNull(),
    stateVersion: revision("state_version"),
    openedAt: timestamp("opened_at"),
    closedAt: integer("closed_at"),
    activeAnalysisId: text("active_analysis_id"),
    activeProposalId: text("active_proposal_id"),
    activeValidationId: text("active_validation_id"),
    activeRecoveryId: text("active_recovery_id"),
  },
  (t) => [
    uniqueIndex("incidents_active_service")
      .on(t.serviceId)
      .where(sql`${t.closedAt} IS NULL`),
    index("incidents_page").on(t.openedAt, t.id),
    check(
      "incident_state",
      sql`${t.state} IN (${sql.join(
        IncidentState.options.map((state) => sql.raw("'" + state + "'")),
        sql.raw(", "),
      )}) AND ${t.epoch} >= 0 AND ${t.stateVersion} >= 0`,
    ),
    check(
      "incident_closed",
      sql`(${t.closedAt} IS NOT NULL) = (${t.state} IN ('RECOVERED','CLOSED_BY_RESET'))`,
    ),
  ],
);

const incidentReference = () =>
  text("incident_id").references(() => incidents.id, { onDelete: "cascade" });
export const evidence = sqliteTable(
  "evidence",
  {
    id: id(),
    serviceId: text("service_id")
      .notNull()
      .references(() => demoService.id),
    incidentId: incidentReference(),
    kind: text("kind", { enum: ["probe", "log"] }).notNull(),
    epoch: revision("epoch"),
    revision: revision("revision"),
    observedAt: timestamp("observed_at"),
    correlationId: text("correlation_id").notNull(),
    payload: json("payload"),
    byteCount: integer("byte_count").notNull(),
  },
  (t) => [
    index("evidence_incident_page").on(t.incidentId, t.observedAt, t.id),
    index("evidence_service_window").on(t.serviceId, t.epoch, t.observedAt),
    index("evidence_correlation").on(t.serviceId, t.epoch, t.correlationId),
    check(
      "evidence_bounds",
      sql`${t.kind} IN ('probe','log') AND ${t.epoch} >= 0 AND ${t.revision} >= 0 AND ${t.byteCount} BETWEEN 0 AND 16384 AND json_valid(${t.payload}) AND length(CAST(${t.payload} AS BLOB)) = ${t.byteCount}`,
    ),
  ],
);

export const analyses = sqliteTable(
  "analyses",
  {
    id: id(),
    incidentId: incidentReference().notNull(),
    mode: mode(),
    outcome: text("outcome", {
      enum: ["queued", "running", "valid", "unavailable", "interrupted"],
    }).notNull(),
    baselineRevision: revision("baseline_revision"),
    evidenceIds: json("evidence_ids"),
    provenance: json("provenance"),
    result: text("result", { mode: "json" }),
    startedAt: timestamp("started_at"),
    finishedAt: integer("finished_at"),
  },
  (t) => [
    index("analyses_incident").on(t.incidentId, t.startedAt),
    check(
      "analyses_bounds",
      sql`${t.mode} IN ('fixture','live') AND ${t.outcome} IN ('queued','running','valid','unavailable','interrupted') AND ${t.baselineRevision} >= 0`,
    ),
  ],
);

export const proposals = sqliteTable(
  "proposals",
  {
    id: id(),
    analysisId: text("analysis_id")
      .notNull()
      .unique()
      .references(() => analyses.id, { onDelete: "cascade" }),
    candidateDigest: text("candidate_digest").notNull(),
    epoch: revision("epoch"),
    baseRevision: revision("base_revision"),
    field: text("field", { enum: ["requestTimeoutMs", "readinessMode"] }).notNull(),
    before: json("before"),
    after: json("after"),
    baselineConfig: json("baseline_config"),
    candidateConfig: json("candidate_config"),
  },
  (t) => [
    check(
      "proposal_change",
      sql`${t.epoch} >= 0 AND ${t.baseRevision} >= 0 AND ${t.before} <> ${t.after} AND (
  (${t.field} = 'requestTimeoutMs' AND json_type(${t.before}) = 'integer' AND json_type(${t.after}) = 'integer'
   AND json_extract(${t.before}, '$') BETWEEN 25 AND 1250 AND json_extract(${t.after}, '$') BETWEEN 25 AND 1250)
  OR (${t.field} = 'readinessMode' AND json_extract(${t.before}, '$') IN ('accepting','misconfigured')
      AND json_extract(${t.after}, '$') IN ('accepting','misconfigured')))`,
    ),
  ],
);

export const validations = sqliteTable(
  "validations",
  {
    id: id(),
    proposalId: text("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    epoch: revision("epoch"),
    revision: revision("revision"),
    candidateDigest: text("candidate_digest").notNull(),
    manifestDigest: text("manifest_digest").notNull(),
    imageDigest: text("image_digest").notNull(),
    checkVersion: text("check_version").notNull(),
    checkOutcomes: text("check_outcomes", { mode: "json" }),
    status: text("status", {
      enum: ["queued", "running", "passed", "failed", "interrupted"],
    }).notNull(),
    cleanupStatus: text("cleanup_status", { enum: ["pending", "clean", "unresolved"] }).notNull(),
    containerId: text("container_id"),
    startedAt: timestamp("started_at"),
    finishedAt: integer("finished_at"),
  },
  (t) => [
    index("validation_proposal").on(t.proposalId, t.startedAt),
    uniqueIndex("validation_active_slot")
      .on(sql`(1)`)
      .where(sql`${t.status} IN ('queued','running') OR ${t.cleanupStatus} <> 'clean'`),
    check(
      "validation_status",
      sql`${t.status} IN ('queued','running','passed','failed','interrupted') AND ${t.cleanupStatus} IN ('pending','clean','unresolved') AND (${t.status} <> 'passed' OR ${t.cleanupStatus} = 'clean')`,
    ),
  ],
);

export const decisions = sqliteTable(
  "decisions",
  {
    id: id(),
    validationId: text("validation_id")
      .notNull()
      .unique()
      .references(() => validations.id, { onDelete: "cascade" }),
    actor: text("actor").notNull(),
    decision: text("decision", { enum: ["approve", "reject"] }).notNull(),
    incidentVersion: revision("incident_version"),
    createdAt: timestamp("created_at"),
  },
  (t) => [
    check(
      "decision_bounds",
      sql`${t.actor} = 'local_operator' AND ${t.decision} IN ('approve','reject') AND ${t.incidentVersion} >= 0`,
    ),
  ],
);

export const recoveryAttempts = sqliteTable("recovery_attempts", {
  id: id(),
  decisionId: text("decision_id")
    .notNull()
    .unique()
    .references(() => decisions.id, { onDelete: "cascade" }),
  proposalId: text("proposal_id")
    .notNull()
    .unique()
    .references(() => proposals.id, { onDelete: "cascade" }),
  step: text("step").notNull(),
  priorConfig: text("prior_config", { mode: "json" }),
  priorRevision: integer("prior_revision"),
  appliedRevision: integer("applied_revision"),
  appliedAt: integer("applied_at"),
  verificationDeadline: integer("verification_deadline"),
  result: text("result", { mode: "json" }),
  createdAt: timestamp("created_at"),
  updatedAt: timestamp("updated_at"),
});
export const rollbacks = sqliteTable(
  "rollbacks",
  {
    recoveryId: text("recovery_id")
      .primaryKey()
      .notNull()
      .references(() => recoveryAttempts.id, { onDelete: "cascade" }),
    expectedCandidateRevision: integer("expected_candidate_revision"),
    restoredRevision: integer("restored_revision"),
    configOutcome: text("config_outcome", {
      enum: ["restored", "prior_already_current", "write_failed", "unknown"],
    }).notNull(),
    healthOutcome: text("health_outcome", {
      enum: ["healthy", "unhealthy", "unverified"],
    }).notNull(),
    createdAt: timestamp("created_at"),
    updatedAt: timestamp("updated_at"),
    reason: text("reason"),
  },
  (t) => [
    check(
      "rollback_outcomes",
      sql`${t.configOutcome} IN ('restored','prior_already_current','write_failed','unknown') AND ${t.healthOutcome} IN ('healthy','unhealthy','unverified')`,
    ),
  ],
);

export const providerHealth = sqliteTable(
  "provider_health",
  {
    routeId: text("route_id").primaryKey().notNull(),
    mode: mode(),
    circuit: text("circuit", { enum: ["closed", "open", "half_open"] }).notNull(),
    consecutiveFailures: integer("consecutive_failures").notNull(),
    openUntil: integer("open_until"),
    rateLimitedUntil: integer("rate_limited_until"),
    recoveryProbeLease: text("recovery_probe_lease"),
    recoveryProbeExpiresAt: integer("recovery_probe_expires_at"),
  },
  (t) => [
    check(
      "provider_health_bounds",
      sql`${t.mode} IN ('fixture','live') AND ${t.circuit} IN ('closed','open','half_open') AND ${t.consecutiveFailures} >= 0`,
    ),
  ],
);
export const providerUsage = sqliteTable(
  "provider_usage",
  {
    id: id(),
    routeId: text("route_id")
      .notNull()
      .references(() => providerHealth.routeId),
    analysisId: text("analysis_id").references(() => analyses.id, { onDelete: "set null" }),
    quotaScope: text("quota_scope").notNull(),
    reservedRequests: integer("reserved_requests").notNull(),
    reservedInputTokens: integer("reserved_input_tokens").notNull(),
    reservedOutputTokens: integer("reserved_output_tokens").notNull(),
    reportedInputTokens: integer("reported_input_tokens"),
    reportedOutputTokens: integer("reported_output_tokens"),
    startedAt: timestamp("started_at"),
    finishedAt: integer("finished_at"),
    outcome: text("outcome").notNull(),
  },
  (t) => [
    index("usage_scope_time").on(t.quotaScope, t.startedAt),
    index("usage_route_time").on(t.routeId, t.startedAt),
    check(
      "usage_counts",
      sql`${t.reservedRequests} > 0 AND ${t.reservedInputTokens} >= 0 AND ${t.reservedOutputTokens} >= 0`,
    ),
  ],
);
export const analysisCache = sqliteTable(
  "analysis_cache",
  {
    cacheKey: text("cache_key").primaryKey().notNull(),
    mode: mode(),
    routeId: text("route_id")
      .notNull()
      .references(() => providerHealth.routeId),
    model: text("model").notNull(),
    schemaVersion: revision("schema_version"),
    configVersion: revision("config_version"),
    response: json("response"),
    expiresAt: timestamp("expires_at"),
    byteCount: integer("byte_count").notNull(),
  },
  (t) => [
    index("cache_expiry").on(t.expiresAt),
    check(
      "cache_bounds",
      sql`${t.mode} IN ('fixture','live') AND ${t.byteCount} BETWEEN 0 AND 16384 AND json_valid(${t.response}) AND length(CAST(${t.response} AS BLOB)) = ${t.byteCount}`,
    ),
  ],
);
export const auditEvents = sqliteTable(
  "audit_events",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    incidentId: incidentReference(),
    type: text("type").notNull(),
    actor: text("actor").notNull(),
    source: text("source").notNull(),
    payload: json("payload"),
    occurredAt: timestamp("occurred_at"),
  },
  (t) => [index("audit_incident_page").on(t.incidentId, t.seq)],
);
export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    actor: text("actor").notNull(),
    key: text("key").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    fingerprint: text("fingerprint").notNull(),
    resultStatus: integer("result_status").notNull(),
    operationId: text("operation_id"),
    receipt: json("receipt"),
    createdAt: timestamp("created_at"),
  },
  (t) => [primaryKey({ columns: [t.actor, t.key] }), index("receipts_created").on(t.createdAt)],
);
