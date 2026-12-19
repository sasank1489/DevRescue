# Implementation plan

Begin only after approval of Phase 2. Use real incremental commits reviewed by the developer. Keep implementation and test evidence tied to the approved [requirements](../requirements.md), [acceptance criteria](../acceptance-criteria.md) and [measurements](../success-metrics.md). Establish the first fixture recovery before broadening gateway integrations or the UI.

| Order and dependency | Delivery slice | Exit verification |
| --- | --- | --- |
| 1. Foundation, after Phase 2 review | Approve the SQLite driver pins, create minimal npm workspaces and shared contracts, pin the lockfile, add migrations, and run a small Windows SQLite/Docker compatibility gate. Review root `AGENTS.md` and add verified commands as they become available. | Compile with selected packages, test a temporary file's migrations, constraints, rollback, WAL reopen and backup, and run a minimal fixed Docker job with no network and clean teardown. |
| 2. Detection and timeline, after 1 | Start the loopback demo and backend, activate SCN-01, produce bounded real probes/logs, persist one incident and add an incident detail view with Socket.IO invalidation. | Three-failure detection and transient/no-duplicate checks, actual event timing sample, restart and reconnect, and denied-origin/token tests. |
| 3. Verified recovery, after 2 | Use one explicit scripted fixture diagnosis through the shared contract. Complete SCN-01 candidate, actual sandbox baseline/candidate/regression checks, approval, config compare-and-set and live verification. Add rejection, SCN-03, stale, duplicate and rollback paths, then interruption/reconciliation. | Docker-backed integration for pass/fail and cleanup, Supertest for state/race guards, Playwright for recovery and failed validation. Verify restored config and health separately. |
| 4. Gateway and remaining fixture, after 3 | Complete the second scripted adapter, typed response validation, quota ledger, circuit breakers, cache and AI unavailable logic. Finish SCN-02. Gate one live adapter on free account eligibility. Add a second verified provider only after the required demo path is stable. | Controlled-clock fixture failover and cache tests, no-call spies, source labels, and conditional synthetic live smoke with account usage evidence. |
| 5. Release, after 3–4 | Wire repeatable GitHub Actions checks and Trivy, run measurement suite, rehearse a tagged zero-key local release, and complete the Codex Evidence Pack using actual session captures. | Clean-checkout scenario run, coverage by critical logic, Trivy filesystem/image scan, separate fixture and live results, and release constraints documented. |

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

- **Developer review gate.** Approve the same-database demo config design and the Drizzle RC pair before scaffolding. Choose a verified stable driver path if the RC cannot pass the small Windows gate. No runtime data or dependencies have been created in Phase 2.
- **Runtime feasibility.** SQLite file replay and Docker validation still need application-level verification. Budget the first smoke work serially due to the low sampled free host RAM. Changes to WSL2 settings would need separate approval.
- **Free live AI.** Verify eligibility, availability and limits after the developer supplies credentials for implementation. One verified live adapter is the target where possible. A fixture-only release has an unresolved submission eligibility question (Q-03).
- **Submission and schedule.** Official deadline, time zone, expected demo length, fixture eligibility and accepted evidence format remain open (Q-01, Q-03 to Q-05). Set milestones after developer availability is known. Verify standard runner access, image distribution and reviewer setup (Q-06). The public repository is confirmed.
