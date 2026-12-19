# Incident and recovery lifecycle

The incident state describes the current workflow. Immutable proposal records and per-operation rows preserve previous runs. Every accepted transition appends an audit event in the same transaction. Evidence updates do not advance the operator's workflow version. The [data model](database-design.md) defines persisted identities and guards.

```mermaid
stateDiagram-v2
    [*] --> DETECTED: Third consecutive failure
    DETECTED --> DIAGNOSING
    DIAGNOSING --> AI_UNAVAILABLE
    DIAGNOSING --> PROPOSED
    AI_UNAVAILABLE --> DIAGNOSING
    PROPOSED --> VALIDATING
    VALIDATING --> VALIDATION_FAILED
    VALIDATING --> AWAITING_APPROVAL
    VALIDATION_FAILED --> VALIDATING
    VALIDATION_FAILED --> DIAGNOSING
    AWAITING_APPROVAL --> REJECTED
    AWAITING_APPROVAL --> APPROVED
    AWAITING_APPROVAL --> VALIDATION_FAILED: Check invalidated
    REJECTED --> DIAGNOSING
    APPROVED --> APPLYING
    APPROVED --> VALIDATION_FAILED: Preflight refuses write
    APPLYING --> VERIFYING_LIVE
    APPLYING --> RECONCILIATION_REQUIRED: Write result uncertain
    VERIFYING_LIVE --> RECOVERED
    VERIFYING_LIVE --> ROLLING_BACK
    ROLLING_BACK --> VERIFYING_ROLLBACK
    ROLLING_BACK --> RECONCILIATION_REQUIRED
    VERIFYING_ROLLBACK --> ROLLBACK_COMPLETE
    VERIFYING_ROLLBACK --> RECONCILIATION_REQUIRED: Target revision uncertain
    APPROVED --> RECONCILIATION_REQUIRED: Interrupted
    VERIFYING_LIVE --> RECONCILIATION_REQUIRED: Interrupted
    VERIFYING_ROLLBACK --> RECONCILIATION_REQUIRED: Interrupted
    RECONCILIATION_REQUIRED --> ROLLING_BACK: Explicit reconcile and candidate current
    RECONCILIATION_REQUIRED --> VERIFYING_ROLLBACK: Prior or restored config confirmed
    ROLLBACK_COMPLETE --> DIAGNOSING: Fault still observed
    DETECTED --> CLOSED_BY_RESET: Guarded reset
    AI_UNAVAILABLE --> CLOSED_BY_RESET
    PROPOSED --> CLOSED_BY_RESET
    VALIDATION_FAILED --> CLOSED_BY_RESET
    AWAITING_APPROVAL --> CLOSED_BY_RESET
    REJECTED --> CLOSED_BY_RESET
    ROLLBACK_COMPLETE --> CLOSED_BY_RESET
    RECOVERED --> [*]
    CLOSED_BY_RESET --> [*]
```

The reset guard requires no job or unresolved cleanup and an exact fixture epoch. Terminal `RECOVERED` remains recorded when the fixture is later reset.

| Transition | Guard and persisted result |
| --- | --- |
| No incident → `DETECTED` | Same epoch and revision, third consecutive failed aggregate sample, no existing active incident. Create evidence attachment and incident together. Later failed samples add evidence. Never accept a fixture scenario name or harness clock as failure evidence. |
| `DETECTED`, `AI_UNAVAILABLE`, `REJECTED`, `VALIDATION_FAILED` or `ROLLBACK_COMPLETE` → `DIAGNOSING` | Explicit operator request on the active fixture with current qualifying failure evidence and current workflow version. Capture a bounded evidence snapshot and current target revision. Clear selected downstream artifacts. Earlier analyses and decisions stay in the timeline. |
| `DIAGNOSING` → `PROPOSED` or `AI_UNAVAILABLE` | Accept one schema-valid diagnosis only with real evidence IDs for that snapshot and matching epoch/revision. Create immutable candidate or record a typed reason with no usable proposal. At restart, mark the abandoned run interrupted and transition to `AI_UNAVAILABLE`. |
| `PROPOSED` or `VALIDATION_FAILED` → `VALIDATING` | The original proposal remains selected, current and unconsumed, with no pending cleanup and one atomic sandbox claim available. Snapshot the exact image, baseline, digest and check version. |
| `VALIDATING` → `AWAITING_APPROVAL` or `VALIDATION_FAILED` | Pass requires successful baseline reproduction, candidate and regression checks, verified identity/current revision, and verified cleanup. A failed job, lost claim, unexpected outcome, unavailable Docker or interrupted job fails the validation. Retain unresolved cleanup lease until verified. |
| `AWAITING_APPROVAL` → `REJECTED`, `APPROVED` or `VALIDATION_FAILED` | Decision includes exact proposal, validation digest and current incident version. Compare passed validation inputs with the current policy, revision and epoch. A stale or invalidated check yields `VALIDATION_FAILED` with a reason. Rejection writes one decision. Approval writes one decision and one queued attempt atomically. |
| `APPROVED` → `APPLYING` or `VALIDATION_FAILED` | One worker claims the attempt. Recheck approval, current revision, manifest/policy, attachment and target. Save exact prior values before write. Any preflight failure before a possible write invalidates the validation and consumes that approved proposal. |
| `APPLYING` → `VERIFYING_LIVE` or `RECONCILIATION_REQUIRED` | Compare-and-set target revision/epoch. Commit the new configuration and revision, recovery attempt state, verification deadline and event atomically. Ambiguous errors or a lost execution context quarantine the attempt. |
| `VERIFYING_LIVE` → `RECOVERED` or `ROLLING_BACK` | Count three consecutive successful scheduled samples begun after commit and completed within 20 seconds, on the same epoch and exact applied revision. Track the elapsed deadline with a monotonic clock for the running attempt and persist UTC deadlines for audit. Mismatches or failures reset the streak. A missed deadline starts rollback. Mismatched target state at restoration is fenced by compare-and-set. |
| `ROLLING_BACK` → `VERIFYING_ROLLBACK` or `RECONCILIATION_REQUIRED` | Restore saved config only if the same epoch and expected applied revision remain current. Persist one forward revision and the rollback record in the same transaction. Failed or uncertain restore needs manual intervention. |
| `VERIFYING_ROLLBACK` → `ROLLBACK_COMPLETE` or `RECONCILIATION_REQUIRED` | On a known prior/restored revision, observe three consecutive live successes within a new 20-second window to mark health healthy. Otherwise mark health unhealthy or unverified based on observed samples. `ROLLBACK_COMPLETE` always means known config outcome and may still require local service intervention. Unknown revision returns to reconciliation. |

## Interruptions and manual reconciliation

At startup, fence mutation until SQLite opens, operation state is inspected, and sandbox leftovers are either removed or marked unresolved. Preserve all known approvals. Any interrupted recovery from `APPROVED` through rollback verification enters `RECONCILIATION_REQUIRED` with the last persisted step. Never resume the original apply. An authenticated operator submits the [reconcile action](api-contracts.md#operator-api) after reviewing the current, prior, applied and restored revision summaries. The server calculates the only safe action. If the known candidate revision remains, restore it using the saved prior values and normal rollback checks. If the known prior or already-restored revision remains, record the appropriate config outcome and verify health with fresh probes. An attempt interrupted before preflight uses the immutable proposal baseline to verify prior state. If current state is unknown, refuse writes, keep the incident blocked and show a local intervention reason. Reset is blocked during uncertainty. The developer may restore a known-good database with DevRescue stopped, or start a new demo data directory while preserving the old evidence for review.

```mermaid
sequenceDiagram
    participant O as Operator
    participant I as Recovery service
    participant S as SQLite
    participant D as Live demo
    I->>S: Startup fences unfinished attempt and records interruption
    O->>I: Request reconciliation with current incident version
    I->>S: Compare current revision and config to attempt snapshots
    alt Known applied revision
        I->>S: Restore saved config using compare-and-set
        I->>D: Verify new restored revision
    else Known prior or already-restored revision
        I->>D: Verify unchanged known revision
    else Unknown state
        I-->>O: Keep recovery blocked for local intervention
    end
    opt Known configuration
        I->>S: Record separate restoration and health outcomes
    end
```

All transitions use an expected incident version, operation ID and applicable target epoch/revision. Startup, worker and API code share the same transition guards. Duplicate operator requests replay a durable receipt. Unique decision and recovery constraints protect against key changes and expired receipts. Late provider responses, Docker output and stale probes cannot promote an obsolete operation. Fixture reset starts a new epoch and increments the revision without erasing previous results.
