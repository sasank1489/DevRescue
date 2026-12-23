# Phase 9 release remediation and Windows runnable release

Phase 10 follow-up: [run 51262854623](https://github.com/sasank1489/DevRescue/actions/runs/51262854623) later passed at `b182e40`, including the Chromium and Trivy gates. The remaining remote checks refer to the final Phase 10 commit. See the [final checklist](final-submission-checklist.md).

Session started on **2026-12-23 at 10:52:48 +05:30**, in a clean Windows checkout on `main` at `39d3b59` tracking `origin/main`. The developer selected GPT-6.2 Sol and High reasoning effort. Those settings were supplied by the developer. Runtime model configuration and token consumption were not independently recorded. Additional expenditure was ₹0.

## Release design

DevRescue runs from a source ZIP or checkout on Windows x64 PowerShell, with Node.js **24.19.0** and npm **11.17.0** for host development and the tested workspace. Use Docker Desktop **29.7.2** with WSL2 and the Linux engine for real validation. The dashboard, API, and demo are independent loopback processes supervised by a single foreground launcher. SQLite lives on the host. The validated recovery target remains one local synthetic service. Docker Compose and hosted deployment add no required capability for this local release architecture. The application never mounts the Docker socket into a container.

The launcher checks the three loopback ports, starts the built API and demo, and waits for the production Next.js dashboard. It uses explicitly selected child environments and bounded Node heaps. The dashboard receives the local API port, and the demo receives only its scoped credential. The API applies reviewed migrations on startup. Ctrl+C stops the processes started by the launcher. Runtime state is kept under `.devrescue-local/` by default.

### Install and run

Run from the source directory in Windows PowerShell. Leave approximately 1.4 GiB free before a combined Edge and Docker rehearsal. Open Docker Desktop yourself if you want real sandbox execution. The dashboard can run keyless without Docker and shows Docker validation as unavailable.

```powershell
node --version
npm --version
docker --context desktop-linux version
npm ci --ignore-scripts
npm run init:release
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:RAYON_NUM_THREADS = '1'
$env:NODE_OPTIONS = '--max-old-space-size=512'
npm run build
```

`npm run init:release` creates the ignored `.env` once, with two independent randomly generated credentials. It preserves existing files and prints no credentials. Open `.env` in an editor, find `OPERATOR_TOKEN` and use it in the dashboard login. Keep `AI_LIVE_ENABLED=false`, `AI_DIAGNOSIS_LIVE_APPROVED=false` and `AI_LIVE_ROUTES=[]` for the default keyless release. No provider key is required.

To enable actual sandbox execution, prepare the fixed Linux x64 image. The official Node base pull and the six Alpine file downloads are the trusted preparation step. The build verifies the signed Alpine packages with the image's Alpine keys and runs package installation with networking disabled. Runtime containers also have networking disabled.

```powershell
docker --context desktop-linux pull --platform linux/amd64 node:24.24.0-alpine3.24@sha256:0a86784c21bbebb1d901d01fcfb06659da580c0d7e81a712d93e4fa2fb3a89f0
node scripts/prepare-validation.mjs
docker --context desktop-linux build --pull=false --network none --platform linux/amd64 -f docker/validation.Dockerfile -t devrescue-validation:local .
docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:local
```

Set one `DEVRESCUE_SANDBOX_IMAGE_ID=sha256:...` entry in `.env` to the inspected ID. The application never pulls an image at validation time. Use the ID matching the reviewed local build.

```powershell
npm run start:release
# In a separate shell, optional read-only checks while the one launcher is running
Invoke-RestMethod http://127.0.0.1:3001/api/v1/health/live
Invoke-RestMethod http://127.0.0.1:3001/api/v1/health/ready
```

Visit [the local dashboard](http://127.0.0.1:3000). The startup check detects occupied or Windows-reserved ports. If needed, set `WEB_ORIGIN=http://127.0.0.1:43880`, `API_PORT=43881`, `DEMO_PORT=43882` and `DATABASE_PATH=.devrescue-local/alternate.sqlite` in `.env` before restarting. Keep all hosts on literal loopback and use three distinct ports. Read the supervisor's own service output if startup fails. The build is a prerequisite for startup. An empty database is initialized on first run. Press Ctrl+C in the launcher terminal to stop all three services. Keep `.env` and the database private. Remove only the validation tag you created when it is no longer needed. Tests and rehearsals use disposable databases.

### Rehearsal and packaging

Use Simulation Lab to activate SCN-01, wait for detection, request fixture diagnosis, inspect the candidate, validate in Docker and approve it explicitly. Wait for the three successful revision-matched live probes displayed in the incident. Reset and repeat for SCN-02. SCN-03 must end with a failed candidate and unavailable approval. The controlled live-only failure is exercised by the Docker and browser harnesses, which verify the exact rollback separately from health. Keyless results carry visible fixture provenance.

After the developer reviews and commits the release revision, produce a source ZIP from that exact revision with `git archive`. Include the reviewed workspace, lockfile, root build and test configuration, startup scripts, fixed Docker sources, docs and public evidence guide. Git excludes ignored `.env`, downloaded APKs, dependency trees, local databases, builds and raw artifacts. Record the commit and archive hash with the submission. Distribute the reviewed archive only after the release gates and developer publication approval.

```powershell
$releaseCommit = git rev-parse HEAD
$archive = Join-Path $env:TEMP 'DevRescue-source.zip'
git archive --format=zip --prefix=DevRescue/ --output=$archive $releaseCommit -- .env.example .gitignore .npmrc .prettierignore .prettierrc.json AGENTS.md README.md eslint.config.mjs package.json package-lock.json playwright.config.ts tsconfig.base.json vitest.config.ts apps packages docker docs scripts tests codex-evidence/README.md codex-evidence/session-template.md codex-evidence/benchmarks
Get-FileHash -Algorithm SHA256 $archive
```

## Monitoring failure and fix

The supplied GitHub run had 79 passed and one failed test. The fake timer held the first transport open beyond the configured interval. Once it completed, the next valid timer delay was zero, so both commits could have exactly the same millisecond timestamp. The test asked for the global latest row and treated a different correlation ID as evidence of missing persistence. SQLite had committed synchronously. With equal timestamps, the UUID tie-break could return either committed probe, independently of completion order. Fake timers made the tie easy to encounter on both systems. There was also a production correctness issue because streak tracking and incident correlation used the same ordering.

Monitor tests now look up the exact notified correlation to verify that row is visible. Latest selection and first-incident probe attachment use observed time and SQLite insertion order for equal timestamps, while the existing public keyset pagination retains its stable time-and-ID cursor. A deliberately reversed UUID-order test covers both ties and carry-forward of the failure streak. When a revision changes before commit, the transaction returns no observation and the monitor skips both dispatch and the recovery observer. The test continues to hold one transport, verifies no overlap, requires persistence before notification, and advances the scheduler after shutdown to ensure no extra requests.

Six serial targeted Windows runs passed three selected cases each. The other six tests existing in that file at that point were outside the filter. A separate offline Linux container using the exact Node 24.19.0 and SQLite 3.53.3 reproduced `older` with the UUID query and returned `newer` with the revised query. That checks SQL behavior on Linux. The complete Linux suite and Chromium job at the amended revision still require the remote workflow. [Starting CI run](https://github.com/sasank1489/DevRescue/actions/runs/51254949825)

## Image remediation

The developer-supplied baseline scan reported 1 critical, 51 high, 48 medium and 28 low findings. The inspected old Linux image had Alpine 3.24.1, BusyBox/r31, musl/r2, OpenSSL 3.5.7-r0 and zlib 1.3.2-r0. Its `tar@7.5.16` was inside `/usr/local/lib/node_modules/npm/node_modules/`. The critical advisory CVE-2026-59873 affects node-tar's extraction limits and lists 7.5.19 as the fix for that issue. Upgrading a single leaf would leave the rest of npm tooling in the image, including separate advisories and the reported unfixed promzard. The runner imports the fixed fixture and Node built-ins. It does not require a package manager or process untrusted archives. [Published node-tar advisory](https://github.com/advisories/GHSA-23hp-3jrh-7fpw)

The refreshed pinned official Node 24.24.0 security base contains Alpine 3.24.4, musl and musl-utils 1.2.6-r3, and zlib 1.3.2-r1. The Alpine index for v3.24 on x86_64 supplies BusyBox, busybox-binsh and ssl_client 1.37.0-r35 and libcrypto3 and libssl3 3.5.10-r0. The staged build applies those five signed archives offline and discards npm, npx, Corepack, Yarn and npm's dependency tree before constructing the final layer. Alpine package metadata stays in the final filesystem so Trivy can scan installed OS packages. The core controller still inspects the exact runtime image and enforces its existing user, no-network, no mounts/socket, read-only, no-new-privileges, capabilities, 512 MiB memory, 1 vCPU, 64-process and deadline limits. This changes container contents without relaxing the isolation contract. [Official Node image](https://hub.docker.com/_/node), [Node security release](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases), [Alpine branches](https://alpinelinux.org/releases/)

| Scan | Critical | High | Medium | Low |
| --- | ---: | ---: | ---: | ---: |
| Starting GitHub scan, developer-supplied findings | 1 | 51 | 48 | 28 |
| First completed local Linux scan | 0 | 0 | 1 | 0 |
| Final completed local Linux scan | 0 | 0 | 0 | 0 |

The first local scan found CVE-2026-4738 in system zlib 1.3.2-r1 at medium severity. The signed update to 1.4-r0 was available in the same Alpine branch and was applied as the sixth offline archive. The final scan used Trivy **0.77.0**, container digest `sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36`, with no container network and the previously fetched DB v2, updated `2026-12-23T01:45:15.301891129Z`. It completed at 05:37:50 UTC with exit 0 and an Alpine 3.24.4 target with 19 packages and no findings. Docker image ID was `sha256:a9ecf354efa054b8fa2f174c98be885276da24799fe712075fdb4eefc2f1ad65` and Trivy reported config digest `sha256:1ec3b65acdc23cff0797731e0d85d367a4ad4776a373ea62b112c1cd638710b7`. Reported image size was 58,303,587 bytes. This includes the visible Alpine package inventory. There were no language-package manifests in the scanned image because it contains only the fixed runner and fixture, Node, and the OS base. [Zlib advisory](https://avd.aquasec.com/nvd/cve-2026-4738)

The scan ran in a bounded Linux container over a saved image archive, with only the archive and a scanner-owned cache mounted and no Docker socket. The Windows Trivy executable was unavailable on PATH. The public starting run independently showed the Trivy scan step succeeded and the critical-findings gate failed. Its monitoring failure skipped the browser gate. The revised workflow fetches the signed inputs, preserves the pinned Trivy download and checksum, and still enforces the critical gate. Chromium remains one worker with keyless fixtures. The developer must push and dispatch the reviewed revision to verify the updated GitHub workflow.

## Free provider readiness

Public provider documentation reviewed on 2026-12-23. The default release routes exclusively to deterministic fixture providers. Adapter output schemas and failure modes remain covered by mocked transports and keyless cases. Developer account tier, available quotas, billing settings and actual usage are still unverified. No live request or account change was made.

| Route | Public eligibility and limits | Wire compatibility |
| --- | --- | --- |
| Gemini `gemini-3.1-flash-lite` | Public price sheet lists a free tier. Project/model RPM, input TPM, and RPD vary. The daily reset is midnight Pacific. Use the active AI Studio project limits and verify billing status. | `generateContent` with API key header, JSON schema response, finish status and usage metadata. [Price and tier](https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite), [limits](https://aistudio.google.com/docs/rate-limits) |
| Groq `openai/gpt-oss-20b` | Public free table lists 10 RPM, 100 RPD, 8,000 TPM and 200,000 TPD. Account limits can differ. Local configured input plus output must fit the conservative published ceilings. | OpenAI-compatible completion, strict structured output and bounded error classification. [Model](https://console.groq.com/docs/model/openai/gpt-oss-20b), [limits](https://console.groq.com/docs/rate-limits), [structured outputs](https://console.groq.com/docs/structured-outputs) |
| OpenRouter `google/gemma-4-31b-it:free` | Published free variant. Availability, free-model capacity, credit and account limits are separate. The app caps local requests at 20/min and 50/day and enforces zero maximum route prices. | OpenAI-compatible completion, response validation and cost guard. [Model](https://openrouter.ai/google/gemma-4-31b-it:free), [limits](https://openrouter.ai/docs/api_reference/limits), [routing](https://openrouter.ai/docs/guides/routing/provider-selection) |

Use the [Phase 8 manual setup](phase-08-testing-review.md#public-provider-review-and-manual-setup) for one eligible backend-only route. Before making even one synthetic outbound request, identify the exact model, confirm the account-level free tier and remaining limits, record an input reservation based on the serialized payload plus adapter margin and up to 512 reserved output tokens, and obtain separate developer approval. Verify actual cost and usage from the account afterward. If free eligibility is uncertain, leave the route disabled. Fixture-only submission eligibility remains an organizer question.

## Automated and offline verification

| Check | Actual result |
| --- | --- |
| Targeted monitoring | Six sequential filtered Vitest runs × three passed, 18 total. No selected case failed. |
| `npm test` | 83 passed, 0 failed, 0 skipped, across 9 test files. |
| Scoped coverage | 83 passed with V8. Detection 94.01% lines and 82.78% branches, gateway 94.14% and 81.33%, recovery 88.23% and 75.63%. Scoped aggregate 90.72% lines and 78.64% branches. All MT-07 thresholds met. |
| Incident and evidence retention | The test filled the incident cap to 100, verified another fault was held, then aged out one case and admitted a replacement without exceeding 100. The evidence test filled the managed payload budget to 50 MiB, verified an additional probe was rejected and kept the protected incident and its evidence intact. This measures managed payload bytes, separate from physical SQLite and WAL overhead. |
| SQLite gate | SQLite 3.53.3, file-backed foreign keys, WAL with abrupt child exit, repeated migration, transaction rollback, reopen and persisted commit passed. |
| Static verification | Type check, lint, formatting and Git whitespace checks passed. The first lint pass identified that the new release supervisor used `AbortController`, absent from the `.mjs` globals allowlist. Adding the standard Node global resolved it. |
| Credential and dependency audits | 133 text files checked, zero credential findings. Both full and production npm audit reported zero vulnerabilities. No npm dependencies or lockfile versions changed. |

```powershell
1..6 | ForEach-Object { .\node_modules\.bin\vitest.cmd run apps/api/test/monitoring.test.ts -t 'keeps one probe cycle|share a wall-clock timestamp|changes before commit' }
npm run typecheck
npm run lint
npm run format:check
npm run db:verify
npm test
npm run test:coverage -- --coverage.reportsDirectory=codex-evidence/local/phase-09/coverage
npm run security:credentials
npm audit --json
npm audit --omit=dev --json
git diff --check
```

After the image is prepared, use the inspected ID and run these harnesses serially. They use alternate ports and temporary databases, and force fixture mode. Run the regular and rollback browser modes in separate invocations.

```powershell
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:local
$env:DEVRESCUE_BROWSER_PHASE = '09'
Remove-Item Env:DEVRESCUE_BROWSER_ROLLBACK -ErrorAction SilentlyContinue
npm run test:browser -- --grep-invert 'restored configuration'
$env:DEVRESCUE_BROWSER_ROLLBACK = 'true'
npm run test:browser -- --grep 'restored configuration'
Remove-Item Env:DEVRESCUE_BROWSER_ROLLBACK
node scripts/smoke.mjs --release-transients
npm run security:docker
node scripts/recovery-smoke.mjs --docker --release-sample
1..3 | ForEach-Object { node scripts/benchmark.mjs --web }
```

## Clean checkout and resource observations

The release rehearsal used a disposable Windows source copy assembled from 138 tracked or unignored source paths. It completed clean `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` with 342 packages in 124.804 seconds. Repeating `npm run init:release` preserved the new credential file byte-for-byte. The production build completed in 76.535 seconds, with 819 MiB host RAM free at launch and one Next.js worker. The clean build's fixture matched the bytes staged in the scanned image (SHA-256 `a7951c27bbc3e33c52637a5623521a2d66286220544c3c6c4709d8897bd376e2`). The alternate launcher ports were 43880–43882. The first launcher probe reached the ready message but its harness treated the optional empty IPC handle as unexpected. All children shut down, and the probe was corrected to check the message itself before checking authentication and timing.

The standard one-worker Edge suite passed four tests from the clean source build, including real Docker SCN-01, SCN-02 and SCN-03. It kept the browser open through a real API restart on the same disposable database, observed the Socket.IO disconnect/reconnect, saw a fresh incident REST request and preserved the revision and unique timeline sequences. The dashboard still showed the recovered incident after browser reload and operator reauthentication.

The separate one-worker rollback test also passed. The two tests selected for the manual Linux Chromium job were repeated with Docker admission disabled and passed on installed Windows Edge. The corrected launcher probe passed production startup, open and authenticated health checks, Edge authentication, Socket.IO connection and IPC-driven shutdown on the documented alternate ports. Cold startup to the launcher ready signal was 8,635 ms. A clean public-asset inspection checked 14 files and found neither generated control secret nor any provider key variable name.

The same launcher probe measured ten fixture incidents with two timeline transitions each. It captured the first animation-frame observation of each specific audit row and compared it with the server timestamp in the rendered `<time>` element. The 20 operator-initiated diagnosis transitions had nearest-rank p95 **55 ms** and max **58 ms**. This includes the dashboard's normal refresh after its own mutation and is separate evidence from the real-backend restart test.

| Working sets in the corrected launcher probe | Ready, MiB | Authenticated Edge session, MiB |
| --- | ---: | ---: |
| API | 96.5 | 65.6 |
| Demo | 74.2 | 59.8 |
| Web | 94.7 | 91.4 |
| Six Edge processes from the browser CDP session | Not started | 505.2 combined |
| `vmmemWSL` | 663.1 | 418.3 |
| Docker backend processes | 96.7 and 22.7 | 71.6 and 11.8 |

Summed process working sets can count some shared pages more than once. These two point samples cannot explain the whole-host peak. The corrected launcher probe recorded 78 samples, with 6,701 MiB initially, 7,463 MiB peak, and 6,243 MiB after all owned processes closed. That run had Docker Desktop available and no validation container. The separate running sandbox in the shortened timeout rehearsal showed **12.28 MiB** against its **512 MiB** enforced limit in a one-shot `docker stats` sample. This captures a waiting validation job, separate from the measured whole-host peaks and from an active compute peak.

| Whole-host memory, one-second samples | Start, MiB | Peak, MiB | Last sample, MiB | Samples |
| --- | ---: | ---: | ---: | ---: |
| Phase 8 standard Edge and Docker | 7,305 | 7,515 | See Phase 8 raw evidence | 60 |
| Phase 9 standard Edge and Docker | 7,304 | 7,621 | 7,182 | 70 |
| Phase 9 rollback run | 6,883 | 7,282 | 7,230 | 63 |
| Phase 9 matched Edge and Docker retest | 6,591 | 7,160 | 6,889 | 56 |

The host has 7,915 MiB physical RAM and four logical CPUs on an i3-1115G4. Docker Desktop reported 3,962,159,104 bytes of Linux engine capacity, distinct from actual working sets. The developer closed idle apps and user-owned unrelated processes and containers remained outside of the rehearsal. Tests and builds ran sequentially. The first standard and rollback samples both exceeded the unchanged **7,168 MiB** release ceiling. The standard peak was 453 MiB over, and 106 MiB higher than the Phase 8 standard run. The absolute host metric includes other Windows and WSL workloads. Changes to sandbox image contents and launch behavior do not establish a host-memory improvement.

After the developer closed remaining idle applications, leaving Docker Desktop, Hyper-V and ChatGPT running, the matched retest began with 1,609 MiB free before launching the harness. The same four Edge/Docker cases passed in 63.850 seconds. Their 7,160 MiB peak met the original ceiling by **8 MiB** while including active Docker check execution. The earlier results remain failures in their observed conditions. This verifies one controlled warm-run condition with a narrow margin. The change in background load prevents attributing the lower peak to the application changes alone.

Application-level review found about 265 MiB in combined ready API, demo and web working sets, below the proposed 768 MiB application-process budget. The supervisor uses production startup, the browser uses one worker, dashboard refresh already coalesces in-flight requests, and Recharts loads dynamically. The SQLite evidence budget and gateway cache are bounded. A further release optimization could attribute retained browser objects by view and scope provider-health fetching when a view and its live-mode controls do not use it. The observed app and controlled sandbox allocations give no evidence that lowering the sandbox limit or trimming essential dashboard state would recover hundreds of MiB. Existing security and workflow limits were preserved.

## Process smoke and isolation edges

`node scripts/smoke.mjs --release-transients` passed from the clean build. It verified two real detections, correlated evidence, reset and reconnect, two-attempt fixture failover, explicit fixture exhaustion, and reopened SQLite audit history. At the release's default two-second cadence, ten additional scripted activations each produced exactly one qualifying probe before reset and **zero new incidents**.

`npm run security:docker` passed against the final scanned image. A real nonzero runner exit was recorded as failed (exit 2, 7,121 ms total). A real container with a simulated malformed host reply was rejected (actual exit 0, 6,898 ms total). The shortened deadline stopped a real running validation job (10,306 ms total including cleanup). Real API startup reconciled a seeded interrupted row and removed an actual orphan in 5,101 ms, rejected a duplicate slot, and created zero recovery attempts. Cleanup checks were clean in each case. These results distinguish real container exit and deletion from deliberately simulated replies and seeded database states.

## Approved-cadence scenario sample

The clean-build process sample uses the default two-second probe interval. Positive detection timing runs from the start of the local activation request to the persisted `openedAt` timestamp on the same host clock. Browser tests are separate and use a shorter interval to keep UI verification bounded.

| Scenario | Attempts | Validation outcome | Live outcome | Durable detection range | Slowest validation |
| --- | ---: | --- | --- | --- | ---: |
| SCN-01 | 10 | 10 passed with the expected timeout baseline and unaffected-path checks | 10 recovered after exactly one apply and three matching samples | 5,496–5,983 ms | 14,679 ms |
| SCN-02 | 10 | 10 passed with the expected readiness baseline and unaffected-path checks | 10 recovered after exactly one apply and three matching samples | 5,412–5,917 ms | 5,744 ms |
| SCN-03 | 5 | 5 reproduced the baseline then rejected the ineffective candidate | 5 approvals blocked, no applies, runtime unchanged | 4,790–5,958 ms | 5,552 ms |

Positive detection p95 was **5,917 ms** with 20/20 detected below 8 seconds. The longest positive time from approval request to observed verified recovery was 6,531 ms. All 25 reported clean validation cleanup, with a bounded 512 MiB memory limit, one vCPU and 64 processes. The full Docker sample exited 0 in 480.226 seconds. It reopened the same SQLite file after a graceful API and demo restart, checked unchanged incident evidence, unique persisted timeline entries and the runtime revision, and read the same fixture result from the persisted cache with zero provider attempts.

The separate controlled live-only regression passed Docker first. Approval applied revision 2, live health did not verify, and rollback exactly restored the previous configuration at revision 3 after 40,105 ms measured from approval to observed completion. The recorded status was `ROLLBACK_COMPLETE`, configuration `restored`, service health `unhealthy`, with a clean validation container and corresponding audit events. It was excluded from the positive recovery rate.

## Comparative performance

Three serial `node scripts/benchmark.mjs --web` runs from the clean build used 40 synthetic archived incidents, three warm-ups and 16 timed requests per route per run with no browser, live AI or active validation. The first command also ran the separately timed memory retest and paired keyless Edge filter before the benchmark measurements. Compare per-route metrics, since command elapsed time includes that preparation. Host contention varied among the recorded phases.

| Metric | Phase 7 baseline to after | Phase 8 separate runs | Phase 9 separate runs |
| --- | --- | --- | --- |
| Incident listing median, ms | 6.61 to 4.77 | 3.93, 3.74, 4.14 | 4.13, 3.63, 4.63 |
| Timeline retrieval median, ms | 3.46 to 4.25 | 3.35, 3.27, 3.33 | 3.68, 3.01, 3.82 |
| Timeline retrieval p95, ms | 8.28 to 6.41 | 4.67, 4.55, 4.81 | 6.30, 8.72, 5.23 |
| Cached fixture median, ms | 5.87 to 10.27 | 8.80, 8.13, 9.14 | 8.81, 8.40, 9.35 |
| Dashboard HTML median, ms | 15.81 to 24.85 | 16.88, 13.93, 25.52 | 19.80, 20.88, 22.05 |
| Default-cadence detection after receipt, ms | 5,632 to 4,231 | 4,491, 4,204, 5,714 | 5,185, 4,219, 4,347 |

The measurements overlap for incident listing, timeline, cached fixture and dashboard performance. Cached fixture requests remained slower than the Phase 7 baseline in these runs. Timeline retrieval medians varied slightly, and Phase 9 p95 values were higher than the Phase 8 three-run range. The browser timing protocol above measures a distinct server-commit-to-DOM interval. Uncontrolled background workload and small per-route samples prevent attributing these differences to a particular code change.

## Acceptance trace and remaining release gates

| Criteria | Phase 9 evidence and limits |
| --- | --- |
| AC-01 | Three-failure detection, correlated evidence, retention caps and ten one-probe transients without an incident. Distinct two-fault family and release-sample evidence below. |
| AC-02, AC-03 | Real fixture diagnosis and typed proposals in the clean build. Structured validation and deterministic two-attempt failover in Vitest and independently running local API. |
| AC-04, AC-05 | Real final-image baseline reproduction, candidate and regression checks, approval gates and revision-matched recovery. SCN-03 cannot authorize an apply. |
| AC-06 | Controlled real rollback and persisted recovery history, plus seeded interruption and real orphan reconciliation. An abrupt interruption during a real live write was not induced. |
| AC-07 | Reconnection on an actual API restart, persisted timeline equality and incident reload. Measured twenty operator-initiated rendered transitions. |
| AC-08 | Loopback authentication, CSP, canary rendering, redaction, no secret markers in clean public assets, and fixture-only local analysis. |
| AC-09 | Verified sandbox isolation, single slot, nonzero/timeout/orphan cleanup and bounded managed evidence. Host memory remains a distinct release gate. |
| AC-10 | Clean keyless installation and local functional rehearsal. New GitHub Linux Chromium, foundation and pinned Trivy workflow outcomes must be collected at the reviewed commit. |
| AC-11, AC-12 | No-cost safeguards under fixture/mocked operation and clear provenance in the dashboard. Real provider behavior and account-level cost remain unverified. |

Raw sanitized test output, local Trivy reports, benchmarks, memory samples and rehearsal probes are under `codex-evidence/local/phase-09/` and ignored by Git. They stay local for review. The [Phase 8 matrix](phase-08-testing-review.md#verification-matrix) tracks the full MVP requirements and associated criteria.

Final cleanup confirmed zero application-labeled validation containers and zero listeners on the release, browser, benchmark, smoke and sandbox test ports. The clean source copy and temporary databases were gone. The two temporary validation tags, two scanner scratch directories and six prepared APK files were removed. Pinned official base and scanner cache images remain available for reruns. Whole-host used memory after that cleanup was 6,628 MiB. No runtime dependency or application lockfile version changed, and no Git commit, push, remote dispatch or publication was performed.

**Release status: locally verified runnable candidate. Publication remains blocked pending the amended GitHub Actions result.** Local image scan reported zero findings. The only passing matched host-memory sample had a narrow 8 MiB margin, and earlier runs exceeded the limit. Record the background conditions with any reproduction. A free-provider smoke still requires account confirmation and separate approval. This phase does not establish fixture-only submission eligibility or independently verify a newer Windows host Node.js release.

After reviewing the staged scope, the developer can commit and push the reviewed version and dispatch the existing manual workflow. These are developer actions. Verify both the foundation job, including Chromium, and the image audit job for the exact pushed SHA before considering publication.

```powershell
git status --short
git diff --check
git add -- .github/workflows/ci.yml .gitignore AGENTS.md README.md eslint.config.mjs package.json apps/api/src/monitoring.ts apps/api/src/telemetry.ts apps/api/test/monitoring.test.ts docker/README.md docker/validation.Dockerfile docker/validation.Dockerfile.dockerignore docs/architecture/sandbox-recovery.md docs/phase-09-release-deployment.md scripts/prepare-validation.mjs scripts/recovery-smoke.mjs scripts/release.mjs scripts/smoke.mjs tests/browser/dashboard.spec.ts
git commit -m "fix(release): harden validation image and verify Windows runner"
git push origin main
gh workflow run ci.yml --repo sasank1489/DevRescue --ref main
gh run list --repo sasank1489/DevRescue --workflow ci.yml --limit 5
$runId = Read-Host 'Enter the run ID for the pushed revision'
gh run watch $runId --repo sasank1489/DevRescue --exit-status
```
