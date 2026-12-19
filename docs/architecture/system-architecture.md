# System architecture

## Context

```mermaid
flowchart LR
    O[Local operator] --> W[Next.js dashboard]
    subgraph H[Windows host with loopback listeners]
        W --> A[Express and Socket.IO]
        A --> D[Synthetic Node.js demo service]
        D --> A
        A --> S[(SQLite)]
        A --> C[Trusted Docker controller]
    end
    C --> J[One isolated Linux validation job]
    A --> P[Eligible cloud AI routes]
    G[GitHub Actions] --> R[Verified local release artifacts]
    R --> O
```

Bind Next.js, Express and demo listeners to `127.0.0.1`. Use proposed fixed reviewer ports 3000, 3001 and 3002. Test launches with overridden ports must use disposable data directories. Express is a single modular backend process. Next.js renders the operator dashboard and drives read and mutation requests from the browser. The demo runs in a small separate process so health is observed over HTTP and process failures remain visible. The Docker job runs a packaged copy of the fixture and test runner inside the WSL2 Linux engine. The host contains all credentials and durable state.

## Component ownership and interfaces

```mermaid
flowchart TB
    UI[Next.js incident UI] --> API[Express routes and Socket.IO]
    API --> I[Incident service and state transitions]
    M[Monitor and detector] --> I
    M --> D[Live demo service]
    D --> T[Internal snapshot and log routes]
    T --> I
    I --> A[Diagnosis engine]
    A --> G[AI gateway and adapters]
    I --> V[Validation engine]
    V --> C[Host Docker controller]
    I --> O[Approval service]
    O --> R[Recovery and rollback]
    R --> M
    I --> P[Persistence and audit]
    R --> P
    G --> P
    P --> B[(SQLite)]
    P --> E[Post-commit event publisher]
    E --> API
```

| Component | Responsibility and interface |
| --- | --- |
| Dashboard | Incident list/detail, evidence, candidate diff and provenance, validation results, operator decisions, recovery and rollback outcomes. REST snapshots remain authoritative. Recharts is deferred until a chart aids an approved flow. |
| API and event delivery | Authenticate local access, validate contracts, require idempotency on mutations, and call application services. Attach Socket.IO to the same Express HTTP server. Publish only committed incident changes. |
| Demo service | Serve fixed `request`, `ready` and `regression` probes. Fetch an immutable runtime snapshot at request start using an internal credential. Return the fixture epoch and revision actually consumed. Emit small structured logs with probe correlation IDs. |
| Monitor and detector | Run one scheduled sample every two seconds, with no overlapping samples and a proposed 1.5 s aggregate timeout. A sample consists of the readiness path and representative request path. Any failed leg makes the sample fail. Transactionally persist evidence, count three consecutive failures in one epoch and open at most one active incident. Scheduled samples remain the source of live verification. |
| Incident service | Own the legal transitions, workflow versions, operation claims and sanitized timeline. Provide incident/evidence snapshots to diagnosis and validation. Preserve previous attempts and decisions when a new run is requested. |
| Diagnosis engine and gateway | Diagnosis builds a bounded immutable request and decodes a typed proposal. The gateway handles route eligibility, quota ledgers, circuit breakers, cache and explicit provenance. The gateway has no access to Docker or recovery writes. |
| Validation engine and Docker controller | The engine prepares the exact baseline, candidate and check manifest. The host controller accepts a typed job and owns a fixed Docker operation set. The job returns a bounded report. Only a verified report can enable approval. |
| Approval and recovery | Persist the decision and, on approval, reserve one recovery attempt. Apply the checked revision with compare-and-set, verify using fresh live samples, and restore the saved configuration if checks fail. |
| SQLite and audit | One Express connection owns reads and writes. Immutable attempts and redacted audit events retain state transitions and committed event sequence numbers. The demo reads its config via the internal API, so there is no second database writer. |

Detection does not consume fixture ground truth. It sees probe results and correlates bounded log evidence. The validation manifest uses the registered epoch and an allowlisted fixture implementation to reproduce the detected failure. Host fixture activation and reset are explicit operator actions and separately timestamped for measurement.

## Complete incident recovery sequence

```mermaid
sequenceDiagram
    participant O as Operator dashboard
    participant M as Monitor
    participant D as Live demo
    participant I as Express incident service
    participant S as SQLite
    participant G as AI gateway
    participant V as Docker validation job
    O->>I: Activate an allowlisted fixture
    loop Every two seconds
        M->>D: Probe request and readiness
        D->>I: Read runtime snapshot and submit correlated log
        D-->>M: Result with epoch and consumed revision
        M->>I: Store probe result
    end
    I->>S: On third failure, open incident and commit audit
    I-->>O: Socket.IO incident change notice
    O->>I: Request explicit fixture or live diagnosis
    I->>G: Sanitized evidence and typed context
    G-->>I: Validated result or AI unavailable
    I->>S: Store analysis and candidate if valid
    O->>I: Request validation for candidate
    I->>V: Run baseline, exact candidate and regression checks
    V-->>I: Bounded check results
    I->>S: Store result, bound to candidate and target revision
    alt Passed and current
        O->>I: Approve or reject exact check result
        alt Approved
            I->>S: Store approval and reserve one attempt
            I->>S: Atomically apply with revision check
            M->>D: Probe actual service using new revision
            alt Three consecutive healthy samples within 20 seconds
                I->>S: Commit recovered outcome
            else Recovery verification fails
                I->>S: Restore prior config with new revision
                M->>D: Verify service on restored revision
                I->>S: Store separate config and health outcomes
            end
        else Rejected
            I->>S: Store rejection
        end
    else Failed or stale
        I->>S: Record reason and withhold approval
    end
    I-->>O: Committed update notice
    O->>I: Fetch authoritative snapshot
```

The [lifecycle](incident-lifecycle.md) defines restart and manual reconciliation. The [contracts](api-contracts.md) define the operator and internal HTTP surfaces.
