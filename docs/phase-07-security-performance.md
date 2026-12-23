# Phase 7 security and performance

## Session and scope

Phase 7 started on Windows on 2026-12-22 at 20:07:09 +05:30, with a clean main at 80490d5. GPT-6.2 Sol and High reasoning effort were developer-supplied. Node was v24.19.0 and npm was 11.17.0. The i3-1115G4 exposed four logical processors. Early available RAM samples were 755 and 846 MiB, with 58.08 GiB free on the workspace drive. The starting Phase 6 build artifacts were used for the pre-change local benchmark. All 72 baseline tests passed. The public Foundation CI run for the starting commit succeeded. [Phase 6 CI run](https://github.com/sasank1489/DevRescue/actions/runs/51083826070)

## Findings and remediation

| Finding | Severity and reachability | Action |
| --- | --- | --- |
| Development lint toolchain resolved minimatch 10.2.6 through typescript-eslint 8.57.0 | Two moderate advisories. This dependency is used by lint tooling and was absent from the production audit findings. | Pinned typescript-eslint 8.77.0 after checking ESLint 10 and TypeScript 5.9 peer compatibility. No runtime package upgrade. |
| JSON was parsed on the application before route authentication | Low local resource exposure. Existing role, Host and Origin checks still guarded state changes. | Moved parsing after role checks on known mutation routes, kept 16 KiB per request, and rejected compressed bodies. Unauthorized malformed requests return authentication errors. |
| Dashboard lacked a production document CSP and frame guard | Defense-in-depth gap with moderate conditional impact. An executable injection path was not confirmed. | Added per-document script nonces, exact local API connection sources, denial of framing, no-referrer, and document no-store. Recharts uses scoped inline style attributes. Script evaluation is enabled only in Next.js development. |
| Authenticated local reconnect churn and frequent invalidations could repeat reads | Low local availability and responsiveness risk. Phase 6 aborted and restarted in-flight snapshots on each refresh. | Bounded Engine.IO admission and handshakes, coalesced notices, queued only the latest revision behind one active request per resource, and stopped fetching hidden summary views. |
| Docker isolation inspection omitted device requests, health checks and restart behavior | Defense-in-depth gap under the trusted Docker daemon and locally configured image boundary. | Pinned the official base digest and added explicit private cgroups, disabled health checks and automatic restart, and rejected unexpected device requests, device rules and temporary mounts. |

The seven npm package entries at baseline were the vulnerable minimatch instance plus transitive lint dependents. The production audit completed with zero findings. Both advisories concern how development tooling handles patterns. The application does not forward incident or provider inputs to this tooling. After the targeted update, `npm ls minimatch --all` showed only minimatch 11.0.19. The repeated full and production npm audits each exited zero and reported zero findings. [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)

### Credential, API and AI review

The credentials for the operator, the demo and external providers stay separate. Only the operator credential is sent by the dashboard, exclusively as an in-memory bearer token and authenticated Socket.IO payload. The API validates method, role, Host, Origin, body, identifiers and bounded pagination before workflow operations. Existing fixture quota, deadline and idempotency guards remain in place. Added tests cover credential-first parsing, uncompressed input and redaction of GitHub-shaped tokens and PEM material. The persistent telemetry path still strips configured values and known bearer and provider formats before storage. Browser and API errors use sanitized messages.

Evidence records are untrusted. The diagnosis projection includes allowed probe fields, correlation and validated log codes. It excludes raw log message text. The gateway retains explicit fixture/live mode, verified eligibility, two-attempt limit, reservation accounting, cache-mode isolation and provenance. Generated proposals require typed fields, current evidence and deterministic validation. The production code keeps credentials out of container input and allows no general shell, image selection or provider tool execution. No live AI or paid route was enabled. Consult the [updated threat model](architecture/security-threat-model.md) for the trust boundaries and residual risks.

Reviewed all four Phase 6 screenshots directly. They show synthetic service metrics, timing, IDs and diagnostic text. No operator, demo or provider credential was visible. The screenshot directory remains ignored. Pattern scans are limited to supported high-confidence formats and cannot prove absence of every possible secret.

### Trivy and CI

Trivy was absent from PATH. The official v0.77.0 Windows archive was 54,285,569 bytes. Download and verification against the release SHA-256 digest succeeded. Windows Application Control blocked execution of trivy.exe. No vulnerability database was fetched, no scan ran, and there are no local Trivy findings to report. No host security settings were changed. The manually triggered Ubuntu scan uses the pinned v0.77.0 Linux binary and its published digest, scans the built validation image and fails if a critical finding is present. This new workflow has not run remotely. Foundation CI now blocks high or critical production npm findings and detected credential patterns. The full development-inclusive audit is informational. Jobs keep read-only repository permissions. [Official Trivy release](https://github.com/aquasecurity/trivy/releases/tag/v0.77.0) · [Trivy database requirements](https://trivy.dev/docs/latest/guide/configuration/db/)

## SQLite and benchmark design

The incident list and detail select audit activity, detection revision and counts in one application-issued SQLite projection. The earlier list performed three extra statements per returned incident. The new projection keeps the existing indexed keyset selection and indexed per-incident lookups. No schema migration was needed. The baseline EXPLAIN QUERY PLAN used incidents_page, evidence_incident_page and audit_incident_page. Recent provider usage used a table scan and temporary sort. The small, aged usage window and absence of a demonstrated bottleneck did not justify an index and migration now.

The serial benchmark uses a new SQLite database, 40 synthetic archived incidents, one actual SCN-02 activation, two-second probes and the three local service processes. Each route has three warm-up requests and 16 measured requests. Reads rotate serially, parse the response, and use local timing. The fixture route reports actual validated cache hits. Startup measures from child launch to readiness. Detection is one observation from the activation receipt until a durable incident was read at 125 ms polling cadence. Host-used memory is sampled once per second. Windows child process working sets and initial HTML-referenced JavaScript bytes are sampled separately. These are uncompressed HTTP payload sizes and snapshots. They do not establish page transfer size, rendering speed, scale, resource behavior with Edge or release p95 targets. With 16 samples, nearest-rank p95 is the maximum. The script prints min, median, mean, p95 and max for each route.

Raw baseline output was saved under the ignored codex-evidence/local/phase-07 directory. Baseline peak host use was 7,349 MiB. That exceeds the 7 GiB MT-06 ceiling even without a browser during this benchmark. The ambient workload contributes to that number.

### Measured before and after

`node scripts/benchmark.mjs --web` exited zero on both builds. The post-change raw output is `codex-evidence/local/phase-07/after.json`.

| Warm endpoint | Median before → after, ms | p95 before → after, ms |
| --- | ---: | ---: |
| Liveness | 2.49 → 3.15 | 3.74 → 6.37 |
| Readiness | 2.78 → 3.36 | 4.88 → 6.23 |
| Monitoring status | 2.98 → 3.45 | 5.52 → 4.91 |
| Incident list | 6.61 → 4.77 | 17.77 → 9.31 |
| Incident detail | 3.57 → 3.62 | 9.96 → 6.96 |
| Evidence | 3.67 → 3.85 | 5.70 → 6.56 |
| Timeline | 3.46 → 4.25 | 8.28 → 6.41 |
| Provider health | 2.71 → 3.42 | 12.66 → 8.52 |
| Cached fixture route | 5.87 → 10.27 | 13.23 → 20.50 |
| Dashboard HTML | 15.81 → 24.85 | 38.48 → 47.30 |

Incident list mean fell from 7.64 to 5.04 ms. Other changes were mixed, including slower cache responses and dashboard HTML in the second run. The two runs are too small to attribute latency changes outside the targeted query to the implementation. HTML-referenced JavaScript changed from 1,086,557 to 1,087,108 bytes across eight files. HTML size changed from 22,824 to 23,364 bytes. Lazy chart loading and bounded tables remain in place. The browser now skips background summary reads outside the views that consume them.

Start times changed from 1,859 → 2,476 ms for the API, 1,434 → 2,072 ms for the demo, and 2,978 → 2,521 ms for Next.js. SCN-02 detection was observed at 5,632 and 4,231 ms after the receipt. Idle Windows working sets in API/demo/web order were 96/74/88 MiB before and 95/74/90 MiB after. After the measured requests they were 106/66/89 and 103/65/111 MiB, respectively. Host sampled peaks were 7,349 and 7,015 MiB. Neither run included Edge or a validation container, so the after run does not establish MT-06 compliance.

## Reproduce locally

Use Windows PowerShell and ports 43920–43922 for Playwright, 43930–43932 for the optional web benchmark, and 43941–43942 for sandbox verification. Keep live routes disabled. Use only localhost synthetic credentials and temporary databases supplied by the harnesses. Before running expensive checks, sample available RAM and run commands serially.

```powershell
node -p "Math.round(require('os').freemem()/1048576)"
npm ls --depth=0
npm audit
npm audit --omit=dev
npm run security:credentials
npm run typecheck
npm run lint
npm run format:check
npm test
npm run db:verify
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:RAYON_NUM_THREADS = '1'
$env:NODE_OPTIONS = '--max-old-space-size=512'
npm run build
npm run benchmark -- --web
```

With Docker Desktop running, inspect the already approved cached base and build only the validation image. On this laptop the browser uses installed Edge and the configured single worker.

```powershell
docker --context desktop-linux image inspect node:24.19.0-alpine
docker --context desktop-linux build --pull=false --network none --platform linux/amd64 -f docker/validation.Dockerfile -t devrescue-validation:phase-07 .
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:phase-07
$env:DEVRESCUE_BROWSER_PHASE = '07'
npm run security:docker
npm run test:browser -- --grep 'authenticates against|drives guarded Docker recovery'
Remove-Item Env:DEVRESCUE_BROWSER_PHASE, Env:DEVRESCUE_SANDBOX_IMAGE_ID
docker --context desktop-linux ps -a --filter 'label=devrescue.validation'
```

Use the existing [Phase 6 startup instructions](phase-06-frontend-dashboard.md#local-startup-and-checks) for ordinary operation.

## Actual Docker verification

Docker client and server were 29.7.2. The no-network build reused the cached Linux amd64 base and produced image `sha256:d22b437bd698ff12aa4c79f408847ca4b380daf069883f2a9b6d72f8c02c3cea` at 58,216,111 bytes. Available RAM was 738 MiB before the build and 826 MiB before the final edge run. No base image download was needed.

| Case | Evidence observed |
| --- | --- |
| Nonzero exit | A real container rejected the synthetic invalid input, exited 2 and was removed in a 9,860 ms harness case. |
| Invalid output | The real container exited 0. The test transport supplied a synthetic malformed report to the controller. It classified the report as invalid and removed the container. The 10,109 ms case mixes real Docker execution and simulated host output. |
| Timeout | Docker inspection confirmed a real detached container was running. The test used a 7,500 ms controller deadline. The adapter returned timeout, then verified cleanup. Total elapsed was 14,573 ms including the final label check. |
| Startup reconciliation | A real new API process reopened seeded interrupted validation state and removed an actual running, correctly owned orphan. In 8,024 ms it recorded interrupted validation with clean cleanup and moved the incident to VALIDATION_FAILED. No decision or recovery attempt was created. The same scratch database rejected a duplicate active slot. |

An early harness run exited 13 because the detached wait had no referenced event-loop handle. I checked the leftover container's immutable ID and two ownership labels, removed that one container and its matching scratch directory, and fixed the harness with a referenced abortable timer. The rerun exited zero with no DevRescue job containers or loopback test listeners remaining. The interruption was seeded rather than caused by crashing a live application, and physical stdout flooding remains covered by automated simulation. Live container pre-start inspection enforced the existing 512 MiB memory/no-extra-swap, one CPU and 64 PIDs alongside private cgroups, no mounts or device requests, no network and IPC, read-only root, non-root user, dropped capabilities, and no-new-privileges.

## Actual browser verification

One installed Edge 159.0.4402.72 worker ran three focused production-build tests on ports 43920–43922. All three passed in 59.3 seconds. The dashboard served a fresh nonce and no-store policy, denied framing, hydrated and rendered charts without CSP console violations, connected and resynchronized through authenticated Socket.IO, and kept persistent browser storage empty. A harmless markup canary sent to the synthetic log route remained text with no matching DOM element. SCN-01 validated in Docker, passed explicit approval and recovered after three fresh live probes. SCN-03 could not authorize approval following its failed Docker check. The paired runtime rollback behavior also remains covered by the automated suite and Phase 6 browser evidence.

Available host RAM was 880 MiB before the browser command and 1,069 MiB after it. One Chrome DevTools Protocol sample from the authenticated overview after chart load reported 13,731,876 bytes of JavaScript heap used and 20,520,960 bytes allocated. This is a renderer heap snapshot with no pre-change counterpart. It excludes Edge working-set memory and cannot establish a browser-wide reduction. The run found zero test listeners, validation containers or new browser scratch directories after shutdown. `overview.png`, `mobile-monitoring.png`, `recovery.png`, and `edge-renderer-heap.json` are stored under the ignored Phase 7 evidence directory.

## Final local checks and file inventory

The final production build passed with 1,161 MiB available at launch, a 512 MiB Node heap and one Next.js build worker. Initial lint found missing timer imports and unsafe throws in harness cleanup. Explicit timer imports and dedicated shutdown functions resolved those findings. The final `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, `npm run db:verify`, `npm run security:credentials`, and `git diff --check` passed. The automated suite reported 76 passed, zero failed and zero skipped across nine files. SQLite 3.53.3 passed foreign keys, WAL abrupt-exit recovery, migration replay, commit, rollback and reopen. The credential scan reviewed 125 text files and found zero matching credential patterns.

A disposable Windows directory with the final root lockfile and all four workspace manifests passed `npm ci --ignore-scripts --prefer-offline --no-audit --no-fund` and `npm ls --depth=0`. npm installed 330 packages. The installed dependency check resolved `@rollup/wasm-node` 4.71.1, Next.js 16.5.3 and Vitest 5.1.2. Available RAM at launch was 794 MiB. The scratch directory was removed and the main install was preserved. This verifies clean dependency installation. The full clean release rehearsal has its own acceptance gate.

The temporary validation image and the blocked portable Trivy executable were removed. Final inventory found zero DevRescue validation containers, zero Phase 7 image tags, and zero Phase 7 test listeners. Three unrelated containers were still running. Available RAM at the final cleanup check was 1,270 MiB.

The final review validated 25 local documentation links. The static dashboard bundle had no operator, demo or provider credential variable names in the targeted scan. Git confirmed main at 80490d5 with 31 worktree entries and zero staged files. The local environment, alternate SQLite file and raw browser evidence paths are ignored.

New files are the dashboard CSP proxy, local-origin helper, snapshot queue and queue tests under `apps/web`, plus `scripts/benchmark.mjs`, `scripts/sandbox-edge.mjs`, `scripts/scan-credentials.mjs`, and this report. Updated files cover the backend request and Socket.IO boundaries, sandbox inspection, the incident read projection, browser refresh and tests, the digest-pinned Docker build, the development-only dependency and lockfile, documentation and the Foundation CI workflow. No migration was added.

## Release traceability and limits

AC-02, AC-03, AC-11 and AC-12 cover typed diagnosis, flow provenance, and fixture gateway safeguards. AC-04 through AC-06 and AC-09 cover isolation, human approval, recovery, cleanup and restart fencing. AC-07 and AC-08 cover authenticated reconnect, snapshot bounds, and protection of credentials and untrusted output. AC-10, MT-07 and MT-08 remain release gates for the complete clean rehearsal, coverage thresholds and remote scan. One detection observation per build is insufficient to certify MT-01. This phase does not certify production suitability.
