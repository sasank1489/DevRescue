# Phase 05 — Diagnosis, sandbox validation and recovery

## Session metadata
- Session start: 2026-12-22 10:31:54 +05:30 (reported by Codex)
- Branch: main; starting commit: `df78376`
- Developer-selected model: GPT-6.2 Sol; reasoning: High (not independently observed)
- Repository: https://github.com/sasank1489/DevRescue
- Evidence type: summarized record of the submitted prompt and reported Stage A/B results; not a verbatim transcript. Retain the native Codex session.

## Prompt summary
Implement evidence-backed diagnosis, immutable typed recovery candidates, deterministic safety checks, isolated Docker validation, explicit operator approval, guarded recovery, three consecutive healthy live probes on the applied revision, rollback and restart reconciliation. Reuse SQLite, gateway and demo infrastructure; keep live AI disabled and costs at zero. Stage A must run with Docker closed; pause for developer confirmation before Stage B. Test SCN-01 timeout, SCN-02 readiness, SCN-03 ineffective candidate, and live-only regression with rollback. Record actual results and limitations; do not commit or start Phase 6.

## Stage A — reported results
- Baseline 42 tests; final 65 passed, zero failures/skips across seven files. Docker transport mocked.
- Structured diagnosis references current incident evidence, uncertainty and provider/model/mode/cache provenance. Immutable candidates change one approved field; reject stale revisions, invalid values and unsupported evidence.
- Fixed local image ID, durable single-job slot, shared synthetic probe behavior; validation requires expected baseline failure, candidate success, unaffected-path regression, identity match and verified cleanup.
- Operator approval binds passing validation and current revision; queues one guarded apply. Three healthy samples within 20 seconds required. Failed verification restores saved configuration; health recorded separately. Ambiguous operations fenced for reconciliation.
- Existing SQLite schema and dependencies unchanged. Persisted incident.changed events; REST authoritative.
- New routes under /api/v1/incidents/:id: POST /analyses, /proposals/:proposalId/validations, /validations/:validationId/decision, /recoveries/:attemptId/reconcile.
- TypeScript, lint, formatting, SQLite verification, contracts/API/demo builds and Git diff checks passed. Initial lint issues corrected; permission-review timeout resolved by separate static and loopback checks.
- Real-process smoke verified detection, fixture diagnosis, persisted proposals and blocked Docker admission for three scenarios. Standalone Node validator resolved SCN-01/02 and retained failure for SCN-03; all regression checks passed. No containers or live AI calls in Stage A. Last free RAM 778 MiB.
- Phase 4 CI reported passing: https://github.com/sasank1489/DevRescue/actions/runs/50467642051

## Stage B — reported actual Docker results
Docker-backed smoke exited 0 after four sequential runs against real local API and demo. Diagnosis/proposals used fixture AI.

| Scenario | Sandbox | Live outcome |
|---|---|---|
| SCN-01 timeout | Baseline failure reproduced; candidate and regression passed | RECOVERED after three healthy probes on applied revision |
| SCN-02 readiness | Baseline failure reproduced; candidate and regression passed | RECOVERED after three healthy probes on applied revision |
| SCN-03 ineffective candidate | Baseline reproduced; candidate still timed out | Approval HTTP 409; no apply; revision unchanged |
| Live-only regression | Candidate passed sandbox | Rollback restored saved configuration at revision 3; health unhealthy |

All four containers exited 0 (runner execution status, not candidate success). Pre-start isolation inspection passed: non-root, disabled networking, read-only root filesystem, 512 MiB memory without extra swap, one CPU, 64 processes. Adapter configured no IPC, host mounts or Docker socket, dropped capabilities, no-new-privileges, 64 KiB output cap and 60-second deadline. Per-user Windows Docker Desktop path support added.

Cleanup: zero DevRescue job containers, smoke listeners or new smoke temporary directories remained. Temporary validation image removed; Node Alpine base cached. Three unrelated containers left running. Host free RAM: 782 MiB at entry, 973 MiB before smoke, 774 MiB afterward.

Final suite: 65 passed, zero failed/skipped. API build, TypeScript, lint, formatting, SQLite and Git diff checks passed. No commit or push reported.

## Verification commands supplied by Codex
```powershell
npm run typecheck
npm run lint
npm run format:check
npm run db:verify
npm test
npm run build:contracts
npm run build -w @devrescue/api
npm run build -w @devrescue/demo
node scripts/smoke.mjs
node scripts/recovery-smoke.mjs
git diff --check
```
The exact Docker-backed smoke invocation and full command transcript are not reproduced here; consult the native session and docs/phase-05-diagnosis-sandbox-recovery.md (Stage B report begins around line 92).

## Traceability and remaining work
FR-03/AC-02 diagnosis and candidates; FR-04/AC-03/AC-11 gateway reuse; FR-05/AC-04 and NFR-02/AC-09 sandbox; FR-06/AC-05/AC-06 approval, recovery and rollback. Actual Docker scenarios supplement Stage A mocked checks. Full traceability in the Phase 5 report.

Pending: actual-container timeout and restart tests, live free-provider eligibility and execution, clean Windows dependency installation, dashboard rendering/reconnect checks, release resource measurements and Phase 5 remote CI. No claim of live AI verification or independent reproduction by ChatGPT. Stage A targeted credential scan reported no matches; review final staged changes before public push.
