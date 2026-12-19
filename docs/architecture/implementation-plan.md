# Implementation plan

Use real incremental commits reviewed by the developer. Keep implementation and test evidence tied to the approved [requirements](../requirements.md), [acceptance criteria](../acceptance-criteria.md) and [measurements](../success-metrics.md). Establish the first fixture recovery before broadening gateway integrations or the UI.

| Order and dependency | Delivery slice | Exit verification |
| --- | --- | --- |
| 1. Requirements and project scope | Approve the problem, MVP, scenarios and metrics. | Completed. |
| 2. System architecture and technical design | Approve the component boundaries, contracts and feasibility plan. | Completed. |
| 3. Repository setup and backend foundation | Establish workspaces, shared contracts, migrations, independent probes, authenticated socket handshake and foundation CI. | See the [Phase 3 report](../phase-03-foundation.md). |
| 4. AI gateway, provider failover, monitoring and incident detection | Add bounded telemetry and deterministic detection, fixture adapters, quotas, circuit breakers, cache and unavailable outcomes. Gate live adapters on verified free accounts. | Three-failure rule, no duplicate incidents, controlled failover, no-call guards and conditional free live smoke evidence. |
| 5. Root cause analysis, fix generation, Docker sandbox and recovery | Connect evidence to diagnosis and typed proposals. Verify checks, approval, compare-and-set, live health, rollback and reconciliation. Cover SCN-01, SCN-02 and SCN-03. | Real Docker pass/fail and cleanup, stale/duplicate guards, interruption checks and separate restored config/health outcomes. |
| 6. Frontend dashboard and real-time integration | Display incident timeline, provenance, validation and decision state. Synchronize REST after reconnect. | Playwright recovery and blocked approval paths, reconnect and event timing. |
| 7. Security auditing and performance optimization | Verify isolation and redaction, audit bring-up risk, and tune bounded retention, latency and host memory. | Trivy filesystem/image scans and approved measurement protocols. |
| 8. Automated testing, integration and technical review | Complete coverage thresholds and full test suites across existing acceptance criteria. | Vitest, Supertest, Playwright and Docker CI outcomes at the reviewed revision. |
| 9. Deployment and runnable release | Package and rehearse the tagged keyless local release from a clean checkout. | Confirm prerequisites, actual demo outcomes and reviewer instructions. |
| 10. Final Codex evidence pack and hackathon submission preparation | Assemble authentic lifecycle evidence and the scoring index. | Reviewed provenance, public repository and release, and organizer submission checks. |

CI plan uses a standard public-repository Linux runner for routine tests and Docker/Trivy, with a small Windows compatibility job or developer-run Windows release rehearsal as needed. Use one Chromium worker. Set least-privilege workflow permissions and pin third-party actions. Gate release on the required test/scan results, and use short-lived sanitized artifacts. No live provider keys in CI. Record failed checks if they occur and capture actual Codex model/effort metadata only when visible. [Hackathon scoring map](../hackathon-alignment.md) · [Evidence guide](../../codex-evidence/README.md)

## MVP requirement and acceptance traceability

| Requirement | Components | Acceptance and planned verification |
| --- | --- | --- |
| FR-01, FR-02 | Demo, monitor, detector, evidence and incident store | AC-01. Vitest streak/epoch tests, Supertest persistence, SCN-01 and SCN-02, MT-01. |
| FR-03 | Diagnosis UI, bounded evidence and typed candidate | AC-02. Vitest and Supertest validation, Playwright presentation and proposal lineage. |
| FR-04 | Adapter interface, quota ledger, breaker and cache | AC-03, AC-11. Controlled-clock fault matrix, request-spy tests and conditional provider smoke, MT-04 and MT-09. |
| FR-05 | Validation service and fixed Docker runner | AC-04. SCN-01/02 happy paths and SCN-03 candidate failure, baseline failure and regression cases. |
| FR-06 | Decision endpoints, config and recovery workers | AC-05, AC-06. Supertest approval, stale and duplicate guards, Playwright approval path, live probes, rollback and forced restart, MT-03. |
| FR-07 | Incident detail, audit store and socket publisher | AC-07. Playwright reconnect/restart and rendered latency, MT-02. |
| FR-08 | Demo activation/reset and gateway provenance | AC-10, AC-12. Keyless fixture rehearsal and explicit source/AI-unavailable assertions, MT-08. |
| NFR-01 | Loopback API, token/Origin gates and redaction | AC-08. Denied credential/origin tests, fixture canary and browser assertions. |
| NFR-02 | Controller and runner isolation | AC-09. Docker config inspection, timeout and restart cleanup, and one-job assertion, MT-05. |
| NFR-03 | Monitoring, storage and resource limits | AC-09, AC-10. Approved latency/memory/retention protocols, MT-01 and MT-05 through MT-06. |
| NFR-04 | SQLite transactions, idempotency and interruption fence | AC-05, AC-06, AC-07. Compare-and-set, preserved decision, replay and reconciliation tests. |
| NFR-05 | Minimal CI and clean local release | AC-10. Vitest, Supertest, Playwright, Trivy and clean release rehearsal, MT-07 and MT-08. |
| NFR-06 | Free-route admission and spend guard | AC-11. Zero-call policy tests, conditional verified zero-cost account/usage evidence, MT-09. |

FR-09 and FR-10 remain advanced and FR-11 remains optional. Do not make those features release prerequisites. The approved phase-1 coverage targets apply per critical area and include adverse paths.

## Open decisions and blockers

- **Runtime feasibility.** Review the Phase 3 compatibility results before provider and monitoring work. Full sandbox validation and release-level resource measurements remain future gates. Changes to WSL2 settings need separate approval.
- **Free live AI.** Verify eligibility, availability and limits after the developer supplies credentials for implementation. One verified live adapter is the target where possible. A fixture-only release has an unresolved submission eligibility question (Q-03).
- **Submission and schedule.** Official deadline, time zone, expected demo length, fixture eligibility and accepted evidence format remain open (Q-01, Q-03 to Q-05). Set milestones after developer availability is known. Verify standard runner access, image distribution and reviewer setup (Q-06). The public repository is confirmed.
