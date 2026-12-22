# Phase 5 diagnosis, sandbox and recovery

## Session and boundary

Started on 2026-12-22 at 10:31:54 +05:30 on the local Windows workspace. Branch `main` started clean at `df78376`. The developer selected GPT-6.2 Sol with High reasoning effort. These settings were supplied by the developer and were not independently detected. The [public Phase 4 Foundation CI run](https://github.com/sasank1489/DevRescue/actions/runs/50467642051) completed successfully for the starting commit. A full clean Windows dependency installation remains pending.

Stage A uses keyless fixtures, disposable SQLite state, and mocked Docker transport tests. Docker Desktop stays closed. Stage B requires the developer to start Docker Desktop and confirm it is running. Stage B results are recorded only after those commands run. Live AI is independently gated by developer authorization and current verified free-route eligibility, and ships disabled.

## Diagnosis and immutable candidates

The analysis request locks an incident version and a target epoch/revision. It records a bounded evidence snapshot from that incident and exact revision. The gateway projection includes approved synthetic configuration, fixed probe/log codes, correlation through evidence IDs, observed times, latency, and a small history of closed outcomes. It carries no raw log text, credentials, paths or fixture selector to a live provider. Phase 4 acknowledgement and Phase 5 diagnosis use distinct schema and prompt versions and retain mode/provider/model/cache provenance.

Responses express a probable cause, explanation, evidence IDs, uncertainty, alternatives, component, investigation direction, one typed change, expected improvement and risks. The deterministic gate requires a cited current failing probe, rejects foreign evidence or unsupported fields, confines a timeout change to an approved integer increase, and requires readiness repair to select `accepting`. Configuration changes use exactly one field. The proposal digest binds the incident, analysis, epoch, revision, complete before and after configurations, and cited evidence IDs. The backend persists the analysis, proposal and audit event together after rechecking the target and selected analysis version. The data layer rechecks the proposal checksum and admissibility before validation and approval.

## Docker implementation and trust boundary

The host adapter uses only Docker Desktop's local Linux context and a configured immutable local image ID. The app does not build or pull images or let an operator submit a Docker command. It resolves the executable from Docker Desktop's machine-wide or per-user installation directory and invokes it with fixed argument arrays and a scrubbed environment. One durable SQLite slot is held during validation or unresolved cleanup. The job carries a bounded stdin manifest and uses generated container names and installation/job labels. The host inspects the created container before starting it, checks exit state and strict JSON report identity, and removes only the verified owned container by its immutable container ID. The runner imports the same pure probe fixture as the live demo and never accepts executable text.

The adapter enforces 512 MiB RAM with no extra container swap, 1 vCPU, 64 processes, non-root UID/GID 65532, disabled network and IPC, no external volumes or Docker socket, read-only root, dropped capabilities, no-new-privileges, and disabled container log persistence. The CLI output budget is 64 KiB, manifest budget 8 KiB and job deadline 60 seconds. Cleanup has a separate 15-second budget. The image requires no writable scratch volume. Docker and its operator-approved image are privileged trusted host dependencies. Each Stage B job passed the pre-start inspection of these container settings before executing the runner. [Docker resource limits](https://docs.docker.com/engine/containers/resource_constraints/) · [None network driver](https://docs.docker.com/engine/network/drivers/none/)

A pass requires the expected baseline failure, a healthy incident-specific candidate check, a healthy unaffected regression check, a matching job and manifest digest, exit code zero, verified cleanup, and a still-current candidate. No Docker result or AI message can create approval. Timeout, cancellation, malformed output, cleanup failure and interrupted execution leave the candidate ineligible. On startup the adapter attempts only cleanup of persisted owned jobs. An unresolved job holds the slot and blocks further validation and fixture reset.

## Human approval, recovery and rollback

An explicit authenticated decision binds the incident version, proposal ID, passing validation ID, manifest digest and current revision. One decision is stored per validation. A successful approval creates one recovery attempt in the same transaction and queues the guarded apply. Rejection and failed validation leave the live configuration unchanged. There is no separate bypass or direct apply endpoint.

Apply compares the epoch and revision, preserves the previous exact configuration and records the new forward revision atomically. The scheduled live monitor must then persist three consecutive fresh, healthy probes on the applied revision, including both incident and unaffected legs, within the 20-second verification window. Stale samples and health regressions cannot establish success.

On a missed verification deadline rollback compares the applied revision, restores saved values through a forward revision and verifies live health separately. The prior faulty baseline may be restored while the service remains unhealthy. Restart fences interrupted attempts in `RECONCILIATION_REQUIRED` instead of replaying an apply. A versioned operator reconciliation can verify a known prior/restored configuration or restore known prior values from a known applied revision. An ambiguous revision stays fenced. Rollback and incident audit history retain the separate configuration and health outcomes.

## API and events

Paths below are relative to `/api/v1/incidents/:id`. POST requests require the local operator bearer token, the configured exact Origin, JSON, and a UUID `Idempotency-Key`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | incident root | Current diagnosis, proposal, validation, decision, recovery and rollback, with snapshot sequence. |
| POST | `/analyses` | Versioned diagnosis request. On success it persists the diagnosis and one candidate together. |
| POST | `/proposals/:proposalId/validations` | Versioned validation of the exact current candidate. |
| POST | `/validations/:validationId/decision` | Approve or reject the exact passed candidate. |
| POST | `/recoveries/:attemptId/reconcile` | Versioned reconciliation of an interrupted recovery attempt. |

Asynchronous transitions return a persisted 202 receipt. Repeating the same operation key and payload returns the original receipt. Snapshot reads and the existing paginated incident timeline remain authoritative. `incident.changed` carries the persisted sequence, workflow state, version and event kind. The notices cover proposal creation, sandbox progress and results, approval, apply, health verification and rollback. They carry no raw container output or provider response. Phase 5 uses the original tables and retains previous attempts in SQLite and the audit timeline. No migration was needed.

## Scenarios and commands

SCN-01 adjusts the request timeout from 100 to 750 ms. SCN-02 changes readiness from `misconfigured` to `accepting`. SCN-03 proposes 200 ms against a 400 ms dependency and must fail candidate validation without a live change. The Stage B harness also runs a fixed live-only regression fixture in an isolated test process and verifies rollback to the previously unhealthy configuration.

Run Stage A serially with Docker Desktop closed:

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
```

After the developer confirms Docker Desktop is running, check memory and cached images first. The build below uses the official amd64 Alpine Node base. Run the pull only if the pinned base is absent from the cache. [Docker Official Node image](https://hub.docker.com/_/node)

```powershell
node -p "Math.round(require('os').freemem()/1048576)"
docker --context desktop-linux version
docker --context desktop-linux info --format 'OSType={{.OSType}} NCPU={{.NCPU}} MemTotal={{.MemTotal}}'
docker --context desktop-linux image ls
docker --context desktop-linux image inspect node:24.19.0-alpine
docker --context desktop-linux pull --platform linux/amd64 node:24.19.0-alpine # Only if missing
docker --context desktop-linux build --pull=false --network none --platform linux/amd64 -f docker/validation.Dockerfile -t devrescue-validation:checks-v1 .
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:checks-v1
node scripts/recovery-smoke.mjs --docker
docker --context desktop-linux ps -a --filter 'label=devrescue.validation'
Remove-Item Env:DEVRESCUE_SANDBOX_IMAGE_ID
```

The smoke harness uses disposable credentials, two private loopback ports and disposable SQLite files. It serializes cases and logs real exit status, inspected limits and cleanup only in the Docker-enabled run. Browser work, production deployment and live paid or free provider requests are outside this verification.

## Evidence status

The Phase 4 baseline `npm ls --depth=0`, `npm run typecheck` and `npm test` passed. The baseline reported 42 tests in 5 files. Host free memory was 802 MiB at entry, 1329 MiB at a later Stage A sample, and 638 MiB before the real-process smoke checks. These are point-in-time readings.

The serial checks completed for lint, formatting, TypeScript, SQLite foreign keys and WAL, contracts, and API/demo builds. Initial lint findings concerned a redundant assignment, unused test type, and control-character validation. They were corrected before those checks passed. An automatic permission review for a combined check timed out before execution. The split static checks and approved test commands proceeded separately.

`node scripts/smoke.mjs` passed the Phase 4 real-process cases. `node scripts/recovery-smoke.mjs` passed diagnosis, proposal and sandbox admission gating for all three cases in actual local processes. Listeners stopped and the disposable SQLite state was removed. The compiled probe fixture and validator runner also ran as standalone Node processes outside Docker. Each exited zero, SCN-01 and SCN-02 resolved the intended check, and SCN-03 retained the timeout with an unaffected regression check. The runner observations provide no evidence of Docker isolation.

The final Stage A `npm test` exited zero with 65 passed, 0 failed and 0 skipped across 7 files. This included the acknowledged-create cleanup fence, stale and foreign evidence guards, approval idempotency, failure classification, recovery and rollback with simulated live probe samples, and restart reconciliation. `git diff --check` passed. The index was empty, no unignored database or environment files appeared, and the targeted provider credential and private key pattern scan returned no matches. Free host memory after the tests was 778 MiB at 11:04:53 +05:30. The Windows Docker Desktop process query returned no matches during Stage A.

## Stage B results

The developer confirmed Docker Desktop was running before Stage B began on 2026-12-22 at 11:07:08 +05:30. Docker client and server both reported 29.7.2. The local Linux engine reported four CPUs and 3,962,163,200 bytes of visible RAM. Free host memory was 782 MiB at entry, 731 MiB before image build, 973 MiB before the smoke, and 774 MiB after it. These are individual samples. Three unrelated containers were already running and were left alone.

The cache held no suitable approved Node image. The single `docker --context desktop-linux pull --platform linux/amd64 node:24.19.0-alpine` succeeded. Docker reported 58,216,406 bytes and digest `sha256:d32cdf619f63fe0471182d08996dd516c6275bb5fd31ae06e55a570bd9e1ad43` for the base. The network-disabled build transferred a 2.67 kB build context, exited zero, and produced the image ID `sha256:bfd3ebc01f2bd8ebcc287c45f196be994c0c3242322321c8d2f11de9fbdec75a`. The local Windows installation was under `%LOCALAPPDATA%\Programs\DockerDesktop`, so the adapter gained support for that fixed executable location. The API rebuilt successfully before the smoke.

`node scripts/recovery-smoke.mjs --docker` exited zero. It used fixture AI and real loopback processes, with a 650 ms probe interval in the isolated test configuration. It verified early approval rejection, idempotent approval, persisted audit records, Socket.IO notices, SQLite foreign-key consistency, and zero live provider usage. Each case ran sequentially in its own validation container, passed inspection of the configured isolation, exited zero, and recorded cleanup as `clean`.

| Case | Docker baseline → candidate | Regression | Observed live outcome |
| --- | --- | --- | --- |
| SCN-01 | `REQUEST_TIMEOUT` → `OK` | `OK` | `RECOVERED` at revision 2 after three healthy samples. |
| SCN-02 | `READINESS_MISCONFIGURED` → `OK` | `OK` | `RECOVERED` at revision 5 after three healthy samples. |
| SCN-03 | `REQUEST_TIMEOUT` → `REQUEST_TIMEOUT` | `OK` | Validation failed, approval returned HTTP 409, no recovery record was created, and revision 7 was unchanged. |
| SCN-01 with a live-only regression | `REQUEST_TIMEOUT` → `OK` | `OK` | Apply reached revision 2. Regression was observed live. Rollback restored the saved configuration at revision 3, with health recorded as `unhealthy`. |

All four jobs reported the inspected hard limits of 536,870,912 memory bytes with equal total memory and swap, 1,000,000,000 NanoCPUs, and 64 processes. The zero container exit statuses show that the runner completed. The application checks the structured outcome separately and rejected the SCN-03 candidate. After the smoke, the Docker label query found zero DevRescue job containers. Both loopback listeners were closed, and there were zero new smoke temporary directories remaining. `docker --context desktop-linux image rm devrescue-validation:checks-v1` removed the exact temporary validation image. A subsequent inventory found zero matches for that tag and zero DevRescue job containers. The prerequisite Node base stayed cached.

After the Docker run, `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm run db:verify`, and `git diff --check` all exited zero. The repeat `npm test` exited zero with 65 passed, 0 failed and 0 skipped in seven files. The targeted credential scan returned no matches. There were zero staged files and zero unignored database or environment files. `main` remained at `df78376`.

| Traceability | Stage A evidence and remaining verification |
| --- | --- |
| FR-03 / AC-02 | Runtime schema, proposal allowlist and evidence checks in automated tests, plus fixture diagnosis and proposal for all three real-process smoke cases. Rendered results remain a browser gate. |
| FR-04 / AC-03 and AC-11, NFR-06 | Versioned diagnosis uses the Phase 4 gateway. Automated tests and smoke used fixture AI. Free-account live transport verification remains pending separate approval. |
| FR-05 / AC-04, NFR-02 and NFR-03 / AC-09 | Actual Docker inspection, validation and cleanup for all four runs. Timeout, cancellation and interruption are covered by mocked tests. Controlled Docker timeout/restart and release resource measurements remain open. |
| FR-06 and NFR-04 / AC-05 and AC-06 | Two real local recoveries with three fresh healthy samples each, one blocked candidate, and one real rollback with separate configuration and health outcomes. Restart, stale candidates, authorization and idempotency also have automated coverage. |
| FR-07 / AC-07 | Persisted lifecycle notifications and authoritative snapshot and timeline routes. Dashboard reconnect and rendered timeline remain browser gates. |
