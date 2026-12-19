import { z } from "zod";
export { z };
export * from "./phase4.js";
export const ServiceId = z.uuid().brand<"ServiceId">();
export const IncidentId = z.uuid().brand<"IncidentId">();
export const RequestId = z.uuid();
export const Revision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const HealthStatus = z.enum(["healthy", "unhealthy", "unavailable"]);
export const ReadinessMode = z.enum(["accepting", "misconfigured"]);
export const RequestTimeoutMs = z.number().int().min(25).max(1250);
export const RecoveryConfig = z.strictObject({
  requestTimeoutMs: RequestTimeoutMs,
  readinessMode: ReadinessMode,
});
export const RecoveryChange = z.discriminatedUnion("field", [
  z.strictObject({ field: z.literal("requestTimeoutMs"), value: RequestTimeoutMs }),
  z.strictObject({ field: z.literal("readinessMode"), value: ReadinessMode }),
]);
export const RuntimeSnapshot = z.strictObject({
  epoch: Revision,
  configRevision: Revision,
  scenario: z.enum(["healthy", "SCN-01", "SCN-02", "SCN-03"]),
  config: RecoveryConfig,
});
export const IncidentState = z.enum([
  "DETECTED",
  "DIAGNOSING",
  "AI_UNAVAILABLE",
  "PROPOSED",
  "VALIDATING",
  "VALIDATION_FAILED",
  "AWAITING_APPROVAL",
  "REJECTED",
  "APPROVED",
  "APPLYING",
  "VERIFYING_LIVE",
  "RECOVERED",
  "ROLLING_BACK",
  "VERIFYING_ROLLBACK",
  "ROLLBACK_COMPLETE",
  "RECONCILIATION_REQUIRED",
  "CLOSED_BY_RESET",
]);
export const LogLevel = z.enum(["info", "warn", "error", "silent"]);
export const StructuredLog = z.strictObject({
  id: z.uuid(),
  epoch: Revision,
  revision: Revision,
  correlationId: z.uuid(),
  observedAt: z.iso.datetime(),
  code: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
  severity: z.enum(["info", "warn", "error"]),
  message: z.string().max(1024),
});
export const AuditEvent = z.strictObject({
  seq: Revision,
  incidentId: IncidentId.nullable(),
  type: z.string().max(64),
  occurredAt: z.iso.datetime(),
  actor: z.string().max(64),
  source: z.string().max(64),
  operationId: z.uuid().nullable(),
  summary: z.string().max(1024),
});
export const ApiError = z.strictObject({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
});
export const ErrorResponse = z.strictObject({ error: ApiError, requestId: RequestId });
export const apiResponse = <T extends z.ZodType>(data: T) =>
  z.strictObject({ data, requestId: RequestId });
export const ProbeResult = z.strictObject({
  ok: z.boolean(),
  epoch: Revision.nullable(),
  configRevision: Revision.nullable(),
  code: z.string(),
});
export type RuntimeSnapshot = z.infer<typeof RuntimeSnapshot>;
export type ProbeResult = z.infer<typeof ProbeResult>;
export type ApiError = z.infer<typeof ApiError>;
export type IncidentState = z.infer<typeof IncidentState>;
export interface ServerEvents {
  "sync.ready": (data: { protocolVersion: 1 }) => void;
  "monitoring.changed": (data: { seq: number; changedAt: string }) => void;
  "provider.changed": (data: { seq: number; changedAt: string }) => void;
  "incident.changed": (data: {
    seq: number;
    incidentId: string | null;
    state: IncidentState | null;
    version: number | null;
    changedAt: string;
  }) => void;
}
export const DEMO_ID = "1b7897c4-5be0-4b39-b157-38f95963d6fb";
