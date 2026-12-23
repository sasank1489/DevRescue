# Phase 8 testing and technical review

The local Windows session began on 2026-12-23 at 10:11:48 +05:30 on clean `main` at `1c66121bdd2b5bc2e218e3099949156256d8c2fd`. The developer selected GPT-6.2 Sol with High reasoning effort. Those values are developer-supplied. Independently detected Codex runtime settings and usage were not recorded.

## Strategy

Use temporary data, forced fixture mode, independent API and demo processes, authenticated REST, actual Docker, and one installed Edge worker. Use mocked provider transport and seeded interruption states for cases where real infrastructure or a live dispatcher is unnecessary. Apply the unchanged [requirements](requirements.md), [acceptance criteria](acceptance-criteria.md), [scenario definitions](project-scope.md#demonstration-scenarios), and [measurement protocols](success-metrics.md). See the [architecture index](architecture/README.md) for component and trust boundaries.

## Verification matrix

Each row gives the requirement or acceptance criterion, the exercised implementation and evidence, and the remaining limitation. Verified describes the stated behavior. Release protocols have their own sample requirements. The smoke harness uses an accelerated 650 ms probe interval, and the benchmark uses the default 2 seconds.

| ID | Expected behavior and implementation | Evidence and result |
| --- | --- | --- |
| FR-01 | Bounded local probes and correlated timestamped logs. [Monitoring](../apps/api/src/monitoring.ts), [telemetry](../apps/api/src/telemetry.ts), [demo](../apps/demo/src/app.ts). | **Verified.** Monitoring, demo, authenticated smoke and actual Docker-backed workflow assert revision-matched samples and correlated logs. |
| FR-02 | Detect sustained failure once and persist its evidence independently of AI. [Telemetry](../apps/api/src/telemetry.ts), [incident routes](../apps/api/src/phase4-routes.ts). | **Verified.** Streak, healthy-after-fault and restart tests, both fault families detected by real processes. The release latency sample remains MT-01. |
| FR-03 | Produce evidence-linked, uncertain diagnosis and exactly one typed change. [Recovery domain](../apps/api/src/recovery/domain.ts), [workflow](../apps/api/src/recovery/workflow.ts), [incident view](../apps/web/components/incident.tsx). | **Verified for fixture.** Workflow tests reject unsupported evidence and actions. All three smoke fixtures yielded a known proposal. Live provider behavior is conditional. |
| FR-04 | Eligibility, quota, failover, bounded attempts, breaker, output validation and cache. [Gateway](../apps/api/src/ai/gateway.ts), [adapters](../apps/api/src/ai/providers.ts). | **Partially verified.** Fixture and mocked-transport tests plus persisted cache reuse. No account or real provider request. See AC-03 and AC-11. |
| FR-05 | Bind a single Docker validation to exact candidate and revision, reproduce failure and check regression. [Controller](../apps/api/src/recovery/sandbox.ts), [runner](../docker/validation-runner.mjs). | **Verified.** Real SCN-01 and SCN-02 pass and SCN-03 fails safely. Mocked sandbox tests exercise isolation, output limits and failures. |
| FR-06 | Explicit operator decision, one guarded apply, actual health confirmation and exact rollback. [Workflow](../apps/api/src/recovery/workflow.ts), [verification](../apps/api/src/recovery/verify.ts). | **Verified.** Local CAS and idempotency evidence, real recovery and controlled rollback. Release repetitions remain MT-03. |
| FR-07 | Incident list/detail, durable activity and authoritative reconnect refresh. [Incident views](../apps/web/components/incident.tsx), [synchronization](../apps/web/lib/sync.ts), [timeline API](../apps/api/src/phase4-routes.ts). | **Partially verified.** Actual process restart and authenticated snapshots preserve activity. Browser reconnect and timings are reported below. The full browser reconnect across API restart and MT-02 sampling remain. |
| FR-08 | Repeatable keyless fixture mode with explicit source labels and reset. [Simulation](../apps/api/src/simulation.ts), [gateway](../apps/api/src/ai/gateway.ts). | **Verified for keyless operation.** All three fixtures and controlled rollback exercised. Live provenance tests use mocked transport. Clean release rehearsal remains MT-08. |
| NFR-01 | Local-only control, credential and origin checks, redaction and safe telemetry. [Security](../apps/api/src/security.ts), [socket](../apps/api/src/socket.ts), [CSP](../apps/web/proxy.ts). | **Partially verified.** API, socket, redaction and evidence shaping tests. Live wire review is conditional and no real credentials were provided. |
| NFR-02 | Fixed non-root validation, no network, mounts or secrets, resource caps and cleanup. [Controller](../apps/api/src/recovery/sandbox.ts), [image](../docker/validation.Dockerfile), [edge harness](../scripts/sandbox-edge.mjs). | **Verified for tested cases.** Successful and failed jobs returned clean ownership checks. Edge evidence and scanner findings are reported separately. |
| NFR-03 | Windows latency, residency, retention and single-job limits. [Telemetry](../apps/api/src/telemetry.ts), [database](../apps/api/src/db/database.ts), [benchmark](../scripts/benchmark.mjs). | **Failed sample.** Host usage exceeded 7 GiB in comparative benchmark samples. Full timing and storage stress protocols remain open. |
| NFR-04 | Durable decisions, fenced interruptions and duplicate/stale guards. [SQLite](../apps/api/src/db/database.ts), [workflow](../apps/api/src/recovery/workflow.ts). | **Partially verified.** Actual clean restart and seeded interruption tests. No abrupt real-process kill during live apply or rollback recorded in Phase 8. |
| NFR-05 | Required tools in CI and reproducible clean release. [CI](../.github/workflows/ci.yml). | **Failed gate.** Starting Linux foundation passed. Manual Trivy failed with one critical vulnerability. Release revision, CI browser execution and clean release rehearsal remain open. |
| NFR-06 | Zero cost, confirmed eligible routes, configured caps and no paid fallback. [Adapters](../apps/api/src/ai/providers.ts), [gateway](../apps/api/src/ai/gateway.ts), [environment template](../.env.example). | **Partially verified.** Zero paid actions and zero real AI calls in this phase. Request spies exercise exclusion and cost guards. Account eligibility and usage evidence remain open. |
| AC-01 | Three qualifying failures, one persisted case and evidence, with transient and duplicate prevention. [Monitoring tests](../apps/api/test/monitoring.test.ts), [smoke](../scripts/smoke.mjs). | **Verified.** Both fault families, revision-linked evidence, streak/reset and deduplication checked. MT-01 uses a separate larger sample. |
| AC-02 | Probable cause, supported citation, uncertainty, source and one typed before/after change. [Workflow tests](../apps/api/test/workflow.test.ts), [browser scenarios](../tests/browser/dashboard.spec.ts). | **Verified for fixture.** Runtime schemas and evidence rejection exercised. Browser result below. |
| AC-03 | Four recoverable error types fail over within budgets, rate/quota/breaker fences, revalidation and exhausted state. [Gateway tests](../apps/api/test/gateway.test.ts). | **Partially verified.** Deterministic tests and fixture API exercise failover, persistence and unavailable. See the exact invocation and timing limits below. |
| AC-04 | Docker baseline failure, post-change checks and regression. Denial for ineffective or inconclusive candidates. [Sandbox tests](../apps/api/test/sandbox.test.ts), [Docker smoke](../scripts/recovery-smoke.mjs). | **Verified.** SCN-01 and SCN-02 passed with their expected baseline codes. SCN-03 and early approval rejected. Mocked checks complement actual Docker failure and cleanup evidence. |
| AC-05 | One approved apply for the exact validation, three matching healthy probes, zero invalid/repeated writes. [Workflow tests](../apps/api/test/workflow.test.ts), [Docker smoke](../scripts/recovery-smoke.mjs). | **Verified.** Concurrent identical approvals replayed one decision. Live apply advanced one revision and verified three samples. Unit cases cover changed candidate and stale revision. |
| AC-06 | Restore the saved config after failed verification and use safe reconciliation after interruption. [Workflow tests](../apps/api/test/workflow.test.ts), [Docker smoke](../scripts/recovery-smoke.mjs). | **Partially verified.** Actual rollback and exact config check plus seeded interrupted recovery/rollback. Actual interruption during a live apply remains open. |
| AC-07 | Timeline updates and reconnection or restart deliver authoritative, duplicate-free state. [Sync tests](../apps/web/test/latest.test.ts), [browser](../tests/browser/dashboard.spec.ts). | **Partially verified.** Bounded refresh queue, reconnect and persisted-process restart are separate checks. Combined browser/API restart and MT-02 remain. |
| AC-08 | Reject local authorization failures, redact and neutralize untrusted evidence, avoid exposing credentials. [Foundation tests](../apps/api/test/foundation.test.ts), [monitoring tests](../apps/api/test/monitoring.test.ts), [workflow tests](../apps/api/test/workflow.test.ts). | **Partially verified.** Synthetic canaries and local boundaries run. Actual account traffic remains disabled. |
| AC-09 | Effective limits, one job, cleanup and approved resource targets. [Edge harness](../scripts/sandbox-edge.mjs), [budget](architecture/resource-budget.md). | **Failed sample.** Isolation and cleanup exercised. Observed host memory exceeded the MT-06 ceiling in samples. Storage-scale and formal cleanup timing remain open. |
| AC-10 | Clean keyless release, clearly labeled execution, CI records all release tools. [README](../README.md), [CI](../.github/workflows/ci.yml). | **Blocked.** Local scenario evidence exists and starting Linux CI passed. Critical Trivy finding, recorded CI browser results and clean release are open. |
| AC-11 | Skip ineligible routes and prove configured live routes remain free. [Gateway tests](../apps/api/test/gateway.test.ts), [provider instructions](#public-provider-review-and-manual-setup). | **Partially verified.** No-request and budget tests ran with known synthetic transports. No live account or billing evidence. |
| AC-12 | Preserve source and explicit unavailability without substituting fixture results for live failures. [Gateway tests](../apps/api/test/gateway.test.ts), [incident view](../apps/web/components/incident.tsx). | **Partially verified.** Fixture provenance in local evidence, live provenance and absence of fallback verified with a mocked transport. |

FR-09 and FR-10 are advanced and FR-11 is optional. All three are **Not applicable** to MVP verification.

## Code review findings

| Priority | Finding | Disposition |
| --- | --- | --- |
| Release blocker | The official manual scan reaches image analysis and returns one critical finding. The job initially logs severity totals only. | Report package, installed and fixed versions, affected target and advisory ID for high and critical findings. Print the exact scanned image ID and keep the zero-critical gate. Redeploying or changing the base before the package and advisory are identified would not establish remediation. |
| High | Groq admission checked published request ceilings but independently configured input and output caps could add up to more than the public free-plan token ceiling. | Fence over-ceiling minute or day configurations before any request and add a zero-call regression test. Account-specific lower limits still require verification. |
| High | The device has limited host headroom, and the benchmark exceeded the approved warm-demo memory ceiling even without browser validation. | Record host samples and component working sets separately. Defer the release-level capacity claim. |
| Medium | The recovery smoke verified rollback outcome and revisions but did not compare exact restored values, exercise concurrent identical approval, or compare persisted evidence across a real process restart. | Extend the existing harness. It checks exact configuration, single apply, correlated fault evidence, timeline and cache after restart. |
| Medium | Gateway tests covered cache expiry and successful half-open recovery separately but the failed trial and live/fixture cache reuse needed independent checks. | Added deterministic regression cases and repeated all four primary failure classes five times. |
| Medium | Browser evidence covered reconnect and recovery but left several navigation views and logout unexercised. | Extend the installed-browser test through Incidents, Sandbox, Audit History, Settings and logout. Add optional one-second host samples to the existing browser evidence path. |
| Medium | Linux CI did not run Playwright. | Add two keyless Chromium cases on manual dispatch. The installed Edge and actual Docker cases run on Windows because the controller admits the local Docker Desktop Named Pipe context. Updated Linux execution remains pending a developer push and dispatch. |

Review covered request middleware and errors, schema and transactions, monitor cadence and correlation, provider eligibility and request fences, exact candidate validation, cleanup and recovery transitions, browser input/rendering/CSP and socket synchronization, and build/test/CI configuration. The tests distinguish an actual restart of both healthy processes, seeded interrupted workflow records, real sandbox failure and a mocked host/transport result.

## CI and Trivy

The public [push run](https://github.com/sasank1489/DevRescue/actions/runs/51248725343) succeeded for the starting commit on GitHub-hosted Linux. It includes clean pinned dependency install, credential scan, dependency audit, type check, lint, format, SQLite verification, Vitest, build and two keyless process checks. Trivy is manually dispatched. The developer triggered [manual run 51248914155](https://github.com/sasank1489/DevRescue/actions/runs/51248914155/job/158303216762), where foundation passed and validation-image audit failed.

The developer supplied the redacted failed-step log after anonymous log retrieval returned HTTP 403. It shows the pinned archive passed SHA-256, Trivy **0.77.0** ran, the vulnerability DB artifact downloaded from `mirror.gcr.io/aquasec/trivy-db:2`, and Trivy examined Alpine 3.24.1 plus one Node package manifest. Counts were **1 critical, 51 high, 48 medium, 28 low**. The step exited 1 as designed. The historical log supplied no package/advisory details, database timestamp or immutable scanned image ID. Local Windows Trivy was unavailable. No container vulnerability is represented as remediated. When the developer reruns the updated workflow, use the exact package/advisory and fixed version to assess whether the affected package is invoked by the fixed sandbox runner and whether a compatible base update or package removal resolves the finding. GitHub also warned that the pinned actions use a Node 20 action runtime and GitHub is currently overriding the runner runtime.

The updated workflow report parser passed a local synthetic check for a critical report, a high-only report and a report with no scanned target. This exercised the reporting code and gate using in-memory inputs. The next real scanner execution requires the developer's push and manual dispatch.

## Public provider review and manual setup

Public documentation was checked 2026-12-23. The repository pins these exact IDs and HTTPS endpoints. The Phase 8 suite exercised request shape and provenance with a mocked transport. Actual account eligibility, service availability and billing evidence remain unverified. No external AI requests were made.

| Provider and model | Endpoint and free-tier constraints |
| --- | --- |
| Gemini `gemini-3.1-flash-lite` | `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent`, API key header. Pricing lists a free tier for this model. View active project rates in AI Studio for RPM, input TPM and RPD. Published daily reset is midnight Pacific. Availability and quota depend on project tier and region. [Pricing](https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite), [rate limits](https://aistudio.google.com/docs/rate-limits). |
| Groq `openai/gpt-oss-20b` | `https://api.groq.com/openai/v1/chat/completions`, bearer key. The public free table listed 10 RPM, 100 RPD, 8,000 TPM and 200,000 TPD. Limits are organization-wide and rate-limit response metadata can indicate remaining quota, reset and retry time. Use a lower local cap that fits the current organization limits. [Model](https://console.groq.com/docs/model/openai/gpt-oss-20b), [limits](https://console.groq.com/docs/rate-limits), [structured outputs](https://console.groq.com/docs/structured-outputs). |
| OpenRouter `google/gemma-4-31b-it:free` | `https://openrouter.ai/api/v1/chat/completions`, bearer key. The exact free variant was listed with a 262K context window. Free variant quotas are subject to account and routing availability. DevRescue caps route configuration at 20 requests/minute and 50/day, prohibits fallback and asks the router for zero maximum prompt, completion and request prices. Use the current key limits and keep a lower local cap if necessary. [Model](https://openrouter.ai/google/gemma-4-31b-it:free), [limits](https://openrouter.ai/docs/api_reference/limits), [routing](https://openrouter.ai/docs/guides/routing/provider-selection). |

1. Choose one listed model and verify model availability, supported region, project/organization tier, request and token limits, reset behavior and the absence of paid charging on the account. Keep the route disabled if you cannot establish free eligibility. No billing, credits or paid fallback are required for the keyless demo.
2. On the applicable official dashboard, manually create a key and configure the corresponding server-only variable, `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`, in the ignored root `.env`. Set a key cap where the provider offers one and keep keys out of screenshots and evidence. [Gemini keys](https://aistudio.google.com/api-keys), [Groq keys](https://console.groq.com/keys), [OpenRouter keys](https://openrouter.ai/settings/keys).
3. Set one entry in `AI_LIVE_ROUTES` with `provider`, the exact `model`, `enabled:true`, a stable nonsecret `accountScope`, `freeConfirmed:true`, verified UTC `verifiedAt` and `expiresAt` no more than seven days later, and all six request/input/output caps below verified limits. Follow the [previous setup example](phase-04-monitoring-ai-gateway.md#manual-credential-setup-for-a-later-live-verification). Keep both `AI_LIVE_ENABLED` and `AI_DIAGNOSIS_LIVE_APPROVED` false until separate authorization.
4. Before any real smoke, record the provider, exact model, account eligibility, settings, one outbound request for one route, and a conservative estimate based on the serialized bounded synthetic evidence plus the adapter reserve. The output allowance is at most 512 tokens. Report actual usage and sanitized account observations only after explicit authorization and actual execution. DevRescue's application limits do not control external provider billing.

## Comparative performance

Three fresh-process runs used the prebuilt starting-commit runtime, 40 synthetic archived incidents, 3 warm-ups and 16 timed requests per route per run. The workload was serial and keyless, with Docker Desktop available and without a validation container or browser. It used the same harness and comparable probe cadence as the historical Phase 7 [baseline](../codex-evidence/benchmarks/phase-07/baseline.json) and [after](../codex-evidence/benchmarks/phase-07/after.json). Host contention was not controlled at the OS level.

| Metric | Phase 7 baseline | Phase 7 after | Phase 8 separate runs |
| --- | ---: | ---: | --- |
| Incident list median, ms | 6.61 | 4.77 | 3.93, 3.74, 4.14 |
| Cached fixture median, ms | 5.87 | 10.27 | 8.80, 8.13, 9.14 |
| Dashboard HTML median, ms | 15.81 | 24.85 | 16.88, 13.93, 25.52 |
| Detection after receipt, ms | 5,632 | 4,231 | 4,491, 4,204, 5,714 |
| Host used peak, MiB | See historical JSON | See historical JSON | 7,195, 7,356, 7,262 (11, 13 and 11 samples) |

The cached fixture path remained consistently above the Phase 7 baseline in this sample. Its elapsed time includes auth, body parsing, cache lookup, a cache-hit audit and a durable mutation receipt. The observed data does not attribute the increase between those steps. The dynamic HTML medians ranged from below the old baseline to just above the Phase 7 after value at identical payload size (23,364 bytes in all three runs), which is consistent with substantial run-to-run variability. Nonce generation and dynamic rendering are required for the observed CSP. No protection was removed and there is no supporting component-level measurement for a performance code change.

Idle working-set ranges: API 95–96 MiB, demo 73–75 MiB, web 90–95 MiB. Final sampled ranges: API 103–104 MiB, demo 63–66 MiB, web 109–112 MiB. The whole-host samples exceeded 7,168 MiB. They do not establish process memory causation, browser RSS, or release compliance. Node detected 7,915 MiB physical and 4 logical cores on the i3-1115G4. C: had approximately 57.58 GiB free. Available RAM was 549 MiB at entry and hit 487 MiB during verification before the developer freed idle memory.

The one-worker Edge runs with real Docker sampled host RAM at one-second intervals. The first run recorded 60 samples from 7,305 to a 7,515 MiB peak. The rollback run recorded 60 samples from 6,832 to a 7,276 MiB peak. Both exceed MT-06's 7,168 MiB ceiling. The browser reported 12,605,012 bytes JavaScript heap used of 21,307,392 bytes allocated via CDP. Renderer JavaScript heap is only one component of Edge memory. Docker enforcement limits are reported separately from actual sandbox and host consumption.

## Actual Docker and process verification

The local Docker Desktop Linux client and engine both reported 29.7.2. The approved base already existed locally. The validation image built with no network for build steps and reused cached layers. The Docker-reported image ID for this local check was `sha256:4d86beb565bbc2a55534f775c9700b08940f7edb3074c547fea561304439403f`. This local check supplies runtime evidence and the GitHub result supplies separate vulnerability findings.

| Scenario | Actual Docker report | Live and persistence result |
| --- | --- | --- |
| SCN-01 | Baseline `REQUEST_TIMEOUT`, candidate and unaffected-path checks `OK`, exit 0. Detection 2,001 ms, validation 10,233 ms. | Concurrent same-key approvals replayed the same decision, one apply, three healthy samples on revision 2, `RECOVERED`. About 2,193 ms from approval request to observed final state. |
| SCN-02 | Baseline `READINESS_MISCONFIGURED`, candidate and regression checks `OK`, exit 0. Detection 1,522 ms, validation 6,999 ms. | One apply, three healthy samples on revision 5, `RECOVERED`. About 1,756 ms from approval request to observed final state. |
| SCN-03 | Expected timeout baseline, candidate still `REQUEST_TIMEOUT`, regression `OK`, exit 0 from the fixed runner with a failed candidate. Detection 2,163 ms, validation 6,543 ms. | Approval rejected with 409, no recovery attempt, exact runtime values and revision 7 preserved until explicit reset. |
| Controlled rollback | Successful Docker baseline/candidate/regression checks, exit 0. Detection 2,202 ms, validation 6,558 ms. | Live-only regression blocked recovery. Revision 2 applied, pre-apply configuration restored exactly at revision 3. Final `ROLLBACK_COMPLETE`, configuration `restored`, service `unhealthy`. About 40,095 ms from approval request to rollback completion. |

All four reported clean container cleanup and effective memory, CPU and process limits of 512 MiB, 1 vCPU and 64 processes. Logs and fault samples were correlated by ID. The normal three-scenario run stopped and restarted live API and demo processes on the same disposable SQLite file. The restarted API served the same incident evidence, timeline entries and runtime revision. The same fixture input used the persisted cache with zero provider attempts. The global snapshot watermark advanced with unrelated audit activity while incident-specific records stayed identical. An early test asserted equality of the global watermark, failed with a later valid snapshot, and was corrected to verify persisted entries and monotonically advancing sequence.

The Docker edge check also exited 0 on the Phase 8 production build. The controller captured real exit 2 and cleaned the job in 6,852 ms overall. A real container paired with a simulated malformed host reply failed closed as `invalid_output` and cleaned up in 6,979 ms overall. A real running container hit the shortened controller deadline and was removed in 10,331 ms overall. The API cleaned an actual running orphan and marked a deliberately seeded interrupted validation `VALIDATION_FAILED` after 5,252 ms from API start. The persisted exclusive slot rejected a second job, and there were zero recovery attempts from that interruption. Timing covers each edge operation as a whole, including job setup where applicable.

The Vitest/Supertest suite also covers denial of stale candidate and incident version, unsupported evidence, invalid configuration, operator rejection, unsafe or ambiguous sandbox replies, rollback and recovery reconciliation, and request replay. Browser approval blocking, concurrent same-key process smoke, seeded interruption, mocked transport faults, and real Docker edges are separate evidence types. There was no abrupt termination of an actual process while a live recovery or rollback write was in flight.

After the integration checks, Docker reported no validation containers and the run-owned image tag was removed after confirming its identity. No harness listener or temporary `devrescue-*` directory created during the session remained. Existing application data and unrelated resources were left outside the harness.

## Automated tests and coverage

The final `npm run test:coverage -- --coverage.reportsDirectory=codex-evidence/local/phase-08/coverage-final` exited 0 with **80 passed, 0 failed, 0 skipped** across 9 files. Four fixture failure classes ran five times with controlled adapter outcomes and two reservations per eligible request. Other gateway cases covered route priority, exclusion, cooloffs, failed and successful half-open trials, quota, cache expiry and mode isolation, schema rejection and explicit unavailability. Actual fixture API failover and exhaustion were exercised separately. No outbound model requests were made. This validates the scripted matrix, with a full release timing and account run still open.

| MT-07 area | Line coverage | Branch coverage | Target |
| --- | ---: | ---: | --- |
| Detection and telemetry | 88.69% | 79.16% | Met |
| AI gateway and provider adapters | 94.14% | 81.33% | Met |
| Recovery decision logic | 88.23% | 75.63% | Met |
| Overall across the seven selected files | 89.94% | 78.12% | Informational |

V8 measured the seven files selected in [Vitest configuration](../vitest.config.ts). The first measured detection result fell short at 66.08% lines and 69.16% branches. The follow-up scheduler test holds a probe, verifies cycles cannot overlap, checks persistence ahead of notification, verifies that a local transport failure opens no incident, and confirms shutdown stops scheduling. The updated run met both thresholds without excluding monitoring code. This coverage scope is narrower than the entire application.

## Check commands and outcomes

| Check | Command and observation |
| --- | --- |
| Starting test suite | `npm test` exited 0 with 76 passing, 0 failed and 0 skipped in 9 files. |
| Dependency setup | `npm install --ignore-scripts --no-audit --no-fund --save-dev --save-exact @vitest/coverage-v8@5.1.2` added 12 packages on Windows. The Vitest-matched provider works with the existing WASM Rollup 4.71.1 alias. No runtime packages were upgraded. |
| Clean Windows compatibility | `npm ci --ignore-scripts --no-audit --no-fund --prefer-offline` exited 0 with 342 packages in a disposable copy of the root lockfile and workspace manifests. `npm ls @vitest/coverage-v8 rollup --depth=0` confirmed both pinned tools. The copy was removed. The public Linux checks ran at the starting commit. The new lockfile still needs a Linux workflow result. |
| Static checks | `npm run typecheck`, `npm run lint`, and `npm run format:check` exited 0. |
| Build and sampled resources | `npm run build` exited 0 with Next.js 16.5.3 compiling the production dashboard. With `NODE_OPTIONS=--max-old-space-size=512` and one build worker, elapsed time was 39.055 seconds. Host used started at 6,744 and peaked at 7,219 MiB across 38 one-second samples. |
| SQLite | `npm run db:verify` exited 0 on SQLite 3.53.3. A real child exited with a committed WAL record and another open transaction. Reopening recovered the committed record only. Repeat migration, foreign keys, commit, rollback and reopen passed. This exercise is separate from workflow interruption tests. |
| Dependency audit | `npm audit --json` and `npm audit --omit=dev --json` exited 0 and each reported zero findings. Container vulnerabilities are separate. |
| Credential review | `npm run security:credentials` exited 0 with 130 text files checked and zero findings. The built public static bundle had no matches for the provider key variable names, control token variable names, or the synthetic Edge test token. Browser and fixture tests use synthetic credentials and telemetry. |
| Actual Edge, standard and rollback | `npm run test:browser -- --grep-invert 'restored configuration'` and a separate `DEVRESCUE_BROWSER_ROLLBACK=true` run selecting the rollback test. Installed Edge 159.0.4402.72, one worker. Four standard cases plus one rollback case passed, 0 failed, 0 skipped, on the starting runtime build. Verified auth, CSP nonce, safe text, navigation, responsive layout, socket reconnect, fresh REST, logout, focus restoration, source, candidate status, guarded approval and persisted recovery/rollback. |
| Updated build, focused Edge | `npm run test:browser -- --grep 'authenticates against'` exited 0 with one pass, 0 failed, 0 skipped. This repeated the expanded auth/navigation test and verified the connection error by aborting the local metadata request in Playwright. The browser remained a real Edge process. |
| Real processes | `node scripts/smoke.mjs` and `node scripts/recovery-smoke.mjs` exited 0 on the Phase 8 production build. Detection, evidence, socket reconnect, reset, explicit fixture exhaustion and audit provenance passed, along with the separate no-Docker admission and same-database restart cases. |
| Docker edge | `npm run security:docker` exited 0. See the edge timings and outcomes above. |
| Repeated timing samples | `node scripts/benchmark.mjs --web` exited 0 three times. Raw localhost results remain under the ignored local evidence path. |
| Documentation and Git | A Node cross-check verified all 26 unique MVP requirement and acceptance IDs and 67 relative links or anchors in this report. `git diff --check` returned 0. No changes were staged. |

Run these checks serially in PowerShell from the repository root. The browser harness owns ports 43920–43922. Leave those and the smoke ports free. Use the same pinned Node/npm versions and Docker Desktop with Linux containers. Live providers remain disabled in these harnesses.

```powershell
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm run format:check
npm run db:verify
npm test
npm run test:coverage -- --coverage.reportsDirectory=codex-evidence/local/phase-08/coverage-final
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:RAYON_NUM_THREADS = '1'
$env:NODE_OPTIONS = '--max-old-space-size=512'
npm run build
node scripts/smoke.mjs
node scripts/recovery-smoke.mjs
npm run security:credentials
npm audit --json
npm audit --omit=dev --json
1..3 | ForEach-Object { node scripts/benchmark.mjs --web }
git diff --check
```

The stage below creates a temporary tag. Choose a different tag if `devrescue-validation:phase-08` already belongs to another run. Remove only the tag created here after completing the selected checks.

```powershell
docker --context desktop-linux build --pull=false --network none --platform linux/amd64 -f docker/validation.Dockerfile -t devrescue-validation:phase-08 .
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:phase-08
node scripts/recovery-smoke.mjs --docker
npm run security:docker
$env:DEVRESCUE_BROWSER_PHASE = '08'
Remove-Item Env:DEVRESCUE_BROWSER_ROLLBACK -ErrorAction SilentlyContinue
npm run test:browser -- --grep-invert 'restored configuration'
$env:DEVRESCUE_BROWSER_ROLLBACK = 'true'
npm run test:browser -- --grep 'restored configuration'
Remove-Item Env:DEVRESCUE_BROWSER_ROLLBACK,Env:DEVRESCUE_SANDBOX_IMAGE_ID
docker --context desktop-linux ps -a --filter 'label=devrescue.validation' --format '{{.Names}} {{.Status}}'
docker --context desktop-linux image rm devrescue-validation:phase-08
```

## Release-readiness checklist

- [ ] Resolve the critical container advisory after identifying its package, reachability and fixed version. Rerun Trivy on the reviewed release image and retain the actual clean result and identity.
- [ ] Run the required Linux workflow at the release revision, including Chromium and image audit, and rehearse a clean supported Windows checkout and keyless release with Docker.
- [ ] Measure MT-01 through MT-06 using their approved counts and workload. Include browser/APIs during a real backend restart, timed render updates, complete isolation cleanup timing, representative peak host memory and 100-incident/50 MiB retention stress.
- [x] Record per-area line and branch coverage against MT-07 for Phase 8.
- [ ] Confirm free-account eligibility and obtain separate approval for a bounded live smoke. Resolve fixture-only submission eligibility if an eligible account is unavailable.
- [ ] Have the developer review exact evidence, screenshots and generated reports before public inclusion. Raw machine-local outputs stay ignored.
