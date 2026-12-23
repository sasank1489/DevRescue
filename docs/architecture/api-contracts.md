# REST and Socket.IO contracts

## Common rules

Use versioned JSON under `/api/v1`. A response uses `{ data, requestId }` and errors use `{ error: { code, message, retryable }, requestId }`. IDs are UUIDs except monotonic revisions, epochs, versions and sequence numbers. Represent these counters as non-negative safe integers. Timestamps are UTC ISO 8601 strings on the wire. Mutations require strict JSON objects and reject unknown fields, non-JSON content, and payloads over 16 KiB. No provider text, secrets, internal stack traces, filesystem paths or credentials appear in error responses. Do not cache API responses in HTTP intermediaries or the browser.

The operator enters a launch-supplied local token into the loopback dashboard. Hold it only in UI memory and send it as a bearer token with requests. Require the token for all operator routes. Bind Express to literal `127.0.0.1`, check `Host` against the configured authority, and require the exact configured UI `Origin` on browser mutations and Socket.IO handshakes. No cookie auth or wildcard CORS. Permit only necessary headers/methods in preflight. An internal credential independently protects the demo routes, with no browser Origin accepted and no CORS exposure. Never send either internal or provider credentials to the dashboard.

Every operator POST requires `Idempotency-Key` as a UUID and carries the expected version or current fixture epoch. Authenticate and structurally validate before evaluating stored receipts. Atomically store `{actor, key, request fingerprint, receipt}` with the accepted operation. Repeating the same request returns its receipt and does not rerun it. Reusing a key across payloads or paths returns `409 IDEMPOTENCY_CONFLICT`. Durable attempt uniqueness applies even after receipt expiry. Asynchronous actions return `202` with `{operationId, incidentId, state, version}`. Fetch snapshots to learn the eventual outcome.

Mutation body parsing follows authentication and origin checks. Send uncompressed JSON. The browser schedules at most one in-flight snapshot request and the newest pending invalidation per resource. Socket.IO closes incomplete namespace connections after five seconds and bounds concurrent Engine.IO sessions.

| Code | Meaning |
| --- | --- |
| `400 INVALID_INPUT`, `413 INPUT_TOO_LARGE`, `415 UNSUPPORTED_TYPE` | Invalid shape, invalid cursor/key, too much data or unexpected content type. |
| `401 UNAUTHENTICATED`, `403 FORBIDDEN` | Absent/invalid credential or wrong Origin/Host/credential scope. |
| `404 NOT_FOUND` | Unknown or purged incident or nested resource. Nested IDs must belong to the named incident. |
| `409 STALE_VERSION`, `STALE_TARGET`, `INVALID_TRANSITION`, `OPERATION_BUSY`, `IDEMPOTENCY_CONFLICT`, `RECONCILIATION_REQUIRED` | State or current inputs disallow the requested change. Refresh state. An accepted operation can later fail with a persisted reason. |
| `429 LOCAL_LIMIT` | Local backpressure on intake. Apply bounded retry delay without creating more work. |
| `503 LOCAL_UNAVAILABLE` | Persistence/startup unavailable or validation admission fenced for cleanup. An admitted Docker job that cannot start records a validation failure. An admitted diagnosis with no eligible route records AI unavailable. |

## Foundation health and metadata

| Method and path | Access | Response data |
| --- | --- | --- |
| `GET /api/v1/health/live` | Loopback host check | `{status:"healthy"}` if the HTTP process responds. |
| `GET /api/v1/health/ready` | Loopback host check | `{status:"healthy"}` after a valid durable demo snapshot can be read, or `503 LOCAL_UNAVAILABLE`. Independent target health is reported by the demo status route. |
| `GET /api/v1/meta` | Operator bearer token | `{name,version}`. |

## Operator API

All rows use operator authentication and common errors. POST rows use receipt idempotency and enforce state checks server-side. GET routes are side-effect free. `version` is the incumbent incident state version, `epoch` is the current fixture epoch.

| Method and path | Input and response data | State-specific validation and errors | Traceability |
| --- | --- | --- | --- |
| `GET /api/v1/demo` | No body. `{serviceId, scenario, epoch, configRevision, actionsAllowed, status}`. Actions are `activate` and `reset` availability. | Fixed target. `503` during initialization if no durable snapshot is available. | FR-01, FR-08, AC-10 |
| `POST /api/v1/demo/activate` | `{scenario: SCN-01 or SCN-02 or SCN-03, epoch}` → `200` with new demo snapshot. | Require idle healthy/reset fixture and no active incident or unreconciled operation. Install only the built-in fixture state and baseline configuration, recording a new epoch and revision. `409` on conflicting session or stale epoch. | FR-08, AC-01, AC-10 |
| `POST /api/v1/demo/reset` | `{epoch}` → `200` with new demo snapshot. | Check lifecycle reset guard, no active job or unresolved cleanup. Atomically close an eligible active incident as `CLOSED_BY_RESET`, install the known healthy fixture and increment revision and epoch. `409` while work or reconciliation is unresolved. Earlier evidence remains subject to retention. | FR-08, NFR-04, AC-06, AC-10 |
| `GET /api/v1/incidents` | Optional opaque `cursor` and `limit` 1–50, default 20. `{items: IncidentSummary[], nextCursor, snapshotSeq}`. | Deterministic newest-first keyset pagination on `(opened_at,id)`. `400` on malformed cursor. | FR-07, AC-07 |
| `GET /api/v1/incidents/:id` | `{incident: IncidentDetail, snapshotSeq}`. Include latest decision, check and recovery summaries and allowed actions. | Read one consistent snapshot. `404` if missing. | FR-01, FR-03, FR-05, FR-06, FR-07, AC-02, AC-07 |
| `GET /api/v1/incidents/:id/evidence` | Optional `after` keyset cursor and `limit` 1–100, default 50. `{items: EvidenceItem[], nextCursor}`. | Cursor scoped to incident, ascending by time and ID. `400` for invalid cursors, `404` for a missing parent. | FR-01, FR-02, AC-01 |
| `GET /api/v1/incidents/:id/timeline` | Optional `afterSeq` and `limit` 1–100, default 50. `{items: TimelineItem[], nextAfterSeq, snapshotSeq}`. | Ascending audit sequence, gaps are valid. Clients resnapshot on subscription and replace pages when retention changes. `400` or `404` as applicable. | FR-07, NFR-04, AC-07 |
| `POST /api/v1/incidents/:id/analyses` | `{mode: "fixture" or "live", version}` → accepted analysis receipt. | Restrict to legal diagnosis transitions and current bounded evidence snapshot. No change of mode during an operation. `409` on invalid state/version. | FR-03, FR-04, FR-08, AC-02, AC-03, AC-11, AC-12 |
| `POST /api/v1/incidents/:id/proposals/:proposalId/validations` | `{version}` → accepted validation receipt. | Claim one sandbox slot, check selected immutable proposal and target binding. `409` on occupied slot/stale candidate. `503` for unresolved sandbox startup cleanup. | FR-05, NFR-02, AC-04, AC-09 |
| `POST /api/v1/incidents/:id/validations/:validationId/decision` | `{decision: "approve" or "reject", version, proposalId, manifestDigest, targetRevision}` → `200` decision receipt for reject or accepted recovery receipt with `decisionId` for approve. | Full binding, current epoch and revision, matching passed validation and cleanup, once per validation and once per approved proposal. No update of target in a reject path. Approval is the only request that can create an apply attempt. `409` on stale inputs or consumed decision. | FR-06, NFR-01, NFR-04, AC-05, AC-06, AC-08 |
| `POST /api/v1/incidents/:id/recoveries/:attemptId/reconcile` | `{version}` → accepted reconciliation receipt. | Only in `RECONCILIATION_REQUIRED` for the active attempt. Derive the action from persisted snapshots, never from operator-supplied values. `409` on unknown current state or wrong attempt/version. | FR-06, NFR-04, AC-06 |

`IncidentSummary` is `{id, serviceId, fixtureEpoch, state, version, openedAt, closedAt, scenarioProvenance}`. `IncidentDetail` extends it with the current target revision, bounded evidence summary, `latestAnalysis` (mode, source, probable cause, uncertainty, evidence IDs, outcome), `proposal` (ID, typed field, before/after values, bound epoch/revision and digest), `validation` (ID, status, manifest digest, executed checks, cleanup status), decision (ID, choice, timestamp), recovery (attempt ID, step, revisions, live check outcome, rollback config and health outcomes) and allowed actions. Missing sections are `null`. `EvidenceItem` has `id, kind, observedAt, fixtureEpoch, revision, correlationId, payload` with a probe/log union from the [database design](database-design.md). `TimelineItem` has `seq, type, occurredAt, actor, source, operationId, summary`. Outcome and source fields are typed enums, and summary is bounded plain text.

Phase 5 implements the incident workflow mutations above and reads their selected records through incident detail. The approval receipt queues the guarded apply. `incident.changed` can include a persisted event `kind` for diagnosis, proposal, validation, approval, recovery, or rollback notices. See the [Phase 5 report](../phase-05-diagnosis-sandbox-recovery.md) for execution and separate fixture, mock, and Docker verification.

Phase 6 extends the existing read projections. `/meta` reports `sandboxConfigured` and `liveDiagnosisAllowed` configuration flags. Incident summaries include `latestActivityAt`, nullable `detectedRevision`, and `evidenceSummary`. Validation detail includes `startedAt` and nullable `finishedAt` as persisted epoch milliseconds. Provider health includes the configured local request and token `budget`. These fields require operator authentication and convey no key material. The [Phase 6 report](../phase-06-frontend-dashboard.md) describes dashboard use and verification.

## Internal demo and probe contracts

The Phase 4 [implemented route list](../phase-04-monitoring-ai-gateway.md#implemented-endpoints-and-events) includes monitoring and provider reads and a dedicated `POST /api/v1/ai/fixture-check` check. This endpoint carries no authority to create an incident analysis or apply a change. Phase 4 emits the existing incident invalidation plus typed `monitoring.changed` and `provider.changed` sequence notices.

| Method and path | Interface and validation | Traceability |
| --- | --- | --- |
| `GET /internal/v1/runtime` on Express | Dedicated demo bearer token. Return `{epoch, configRevision, scenario, config}` from the fixed row. Reject any target selector. `401/403` on failed boundary, `503` when storage is unavailable. Safe to repeat. | FR-01, FR-06, AC-01, AC-05 |
| `POST /internal/v1/logs` on Express | Dedicated demo token. `{id, epoch, revision, correlationId, observedAt, code, severity, message}` → `204`. Validate assigned service and epoch, redact before storage, deduplicate by evidence ID. `409` on conflicting ID or stale epoch, `429` on intake cap. Logging is best-effort within a deadline. | FR-01, NFR-01, AC-01, AC-08 |
| `GET /probe/request`, `/probe/ready`, `/probe/regression` on demo | Fixed paths, internal token, optional validated monitor correlation header. `{ok, epoch, configRevision, code}` with `200` healthy or `503` failure. Monitor records its own elapsed time. Bind runtime read to each probe, with `null` revision on transport/config failure. No side effects except bounded log emission. | FR-01, FR-05, FR-06, AC-01, AC-04, AC-05 |

## Socket.IO and reconnect

Use Socket.IO protocol v4 at `/socket.io` on Express. Validate the host and origin for both polling and WebSocket and use the operator token in the authenticated handshake payload. Send server-only `sync.ready` with `{protocolVersion: 1}` and `incident.changed` with `{seq, incidentId, state, version, changedAt}`. `incidentId`, `state` and `version` are nullable for fixture or retention changes that invalidate a list. Events carry identifiers and state summaries. Every event corresponds to a committed audit sequence. No socket message can change state or approve anything.

Attach listeners before connecting. After `sync.ready`, buffer invalidations, fetch fresh REST snapshots for the visible list and detail, and discard buffered notices covered by each snapshot's `snapshotSeq`. Process remaining notices by refetching affected data, coalescing bursts with a short bound. Apply a response only if it is newer for its view. Deduplicate by sequence and render timeline rows by sequence key. Repeat the same process on reconnect, restart, and tab focus, and refetch on a modest fallback interval while the socket is unavailable or a notice may have been lost. Never infer a missing delivery from contiguous global IDs or depend on Socket.IO buffering for recovery. [Socket.IO delivery guarantees](https://socket.io/docs/v4/delivery-guarantees/)
