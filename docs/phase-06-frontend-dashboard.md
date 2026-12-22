# Phase 6 operator dashboard

## Session

Phase 6 began on 2026-12-22 at 11:28:19 +05:30 on Windows. Branch main started clean at 51c65fc. GPT-6.2 Sol and High reasoning effort were developer-supplied settings. The baseline ran 65 tests in seven files. The public Phase 5 Foundation CI run completed successfully for the starting commit. [GitHub Actions run](https://github.com/sasank1489/DevRescue/actions/runs/50985113129)

## Architecture and design

The Next.js App Router serves a single local dashboard. Hash links preserve incident deep links without putting credentials into a URL. The Workspace owns one operator session and one authenticated Socket.IO connection. View modules consume typed REST resources and render workflow results from the backend. Shared models from the existing contracts workspace cover identity, workflow states, monitoring, diagnosis and sandbox data. The frontend runtime schemas validate response projections before components consume them.

The dark-first shell uses desktop and mobile navigation, locally installed system fonts, responsive Tailwind v4 layouts, shadcn/ui-style source primitives for cards, buttons and badges, Lucide icons, and on-demand Recharts. Light theme and collapsed sidebar are in-memory view preferences. A native modal provides keyboard handling, Escape, focus containment and focus restoration for authentication and operator decisions. Status badges include text and icons. Charts expose a text summary and Monitoring displays the underlying probe table. Reduced-motion preferences suppress transitions and loading animation.

| View | Source and behavior |
| --- | --- |
| Overview | Monitor status, latest 50 incident records, demo target revision, eligible provider routes and up to 24 recent probes. Active count is the number of records with no close time. Verified recovery count is the number of rows in RECOVERED. Available routes match the selected mode and exclude blocked routes and active cooldowns. |
| Incidents | Paginated incident list with a search and state filter for the current page. Detail includes persisted evidence, explicit fixture or live diagnosis provenance, immutable before/after candidate, exact sandbox outcome, decision, live verification and rollback. |
| Monitoring | Recent persisted elapsed milliseconds by leg, consecutive probe counters, target revision and bounded historical pages. Missing legs remain missing in the chart. The incident detail displays correlated logs. |
| AI Gateway | Known supported providers, configured model eligibility, breaker and cooldown, displayed local budgets, bounded attempt history, and authorized fixture-only success/failover/exhaustion controls. |
| Sandbox | Per-incident configured Docker status, candidate ID and digest, baseline/candidate/regression results, runtime evidence, limits, duration, exit and cleanup. A job that never executed does not display Docker execution provenance. |
| Simulation Lab | Three authorized fixture scenarios, explicit activation/reset confirmation bound to the displayed epoch, state and link to the detected incident. The controlled live-only rollback remains a test harness scenario. |
| Audit history | Per-incident chronological persisted events, sequence keys and bounded cursor pages. The backend exposes an incident timeline, so the selector uses recent persisted incidents and older timelines remain reachable through Incident Management. |
| Settings | Version, backend and live connection, monitoring settings, target revision, configured sandbox status, explicit diagnosis mode, and logout. External live eligibility and approval are backend-controlled. |

## Authority and synchronization

The operator submits the local bearer token in a password field. A successful authenticated GET to /api/v1/meta starts an in-memory session. Fetch uses the configured literal loopback API and rejects redirects. It omits cookies, caching, and referrers. The authenticated Socket.IO handshake uses the same scoped token. Browser reload or disconnect clears credentials and aborts active requests. A rejected credential ends an active local session. The API keeps exact Host, Origin, operator token and internal credential checks.

Mutations send UUID idempotency keys and the authoritative version or epoch. The browser blocks duplicate in-flight actions, waits for server receipts, refreshes after errors and does not automatically replay ambiguous requests. The approval dialog shows the exact candidate, current and proposed values, revision, validation and risks. Refreshes invalidate stale confirmations. The backend verifies exact identity and revision and remains the only authority for state transitions. Status panels separate configuration restoration from post-rollback health.

On sync.ready, reconnect or tab focus, the dashboard refreshes authoritative REST snapshots. It validates sequence notices, deduplicates per topic and coalesces them for 220 ms. Evidence-only notices refresh incident detail without making another readiness request through the demo status route. Resource requests are canceled on view changes and superseding refreshes, so earlier responses cannot replace newer snapshots. A visible-tab refresh every 20 seconds covers lost notices and stable-status probe accumulation. A disconnected socket shows that data may be stale. Idle dashboards do not submit mutations.

The existing routes gained additive read projections only. Metadata returns whether an image is configured and whether server configuration allows live diagnosis. Neither field proves Docker engine availability or provider account eligibility. Incident summaries include latest audit time, detected revision when retained and evidence counts. Provider health includes the configured local budget. Validation detail includes persisted start and finish times. No new endpoints, schema migrations or provider calls were introduced.

## Local startup and checks

Use Windows PowerShell, Node.js 24.19.0, npm 11.17.0, and locally installed Edge for the browser checks. Install only when the lockfile or dependencies change. Configure two distinct credentials in the root .env using the example. Open the literal URL displayed by Next.js, http://127.0.0.1:3000.

```powershell
npm ci --ignore-scripts
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Configure distinct OPERATOR_TOKEN and DEMO_TOKEN values in .env.
$env:NEXT_TELEMETRY_DISABLED = '1'
npm run build
npm run dev
```

In a second terminal from the repository root:

```powershell
npm run start -w @devrescue/web
```

Enter the local operator token in the dashboard. For a different API port, set the non-secret DEVRESCUE_WEB_API_PORT before starting the dashboard and use the matching API_PORT at backend startup. Keep WEB_ORIGIN equal to the actual literal loopback dashboard origin. Configure DEVRESCUE_SANDBOX_IMAGE_ID on the API for Docker validation using the [Phase 5 instructions](phase-05-diagnosis-sandbox-recovery.md#scenarios-and-commands). No provider keys are needed.

Windows may reserve the default local ports while Docker Desktop is running. If startup reports EACCES, check `netsh interface ipv4 show excludedportrange protocol=tcp`. For this host, use 43920 for the dashboard, 43921 for the API, 43922 for the demo, and a distinct local database path. Set `API_PORT=43921`, `DEMO_PORT=43922`, `WEB_ORIGIN=http://127.0.0.1:43920` and `DATABASE_PATH=.devrescue-local/devrescue-alt.sqlite` in `.env`. In the dashboard terminal, set `$env:DEVRESCUE_WEB_API_PORT = '43921'` and run `npm run start -w @devrescue/web -- --port 43920`. Open `http://127.0.0.1:43920`.

Stop local processes before testing if they occupy ports 43920, 43921 or 43922. The Playwright harness uses those alternate ports, a temporary database, synthetic operator credentials, one Edge worker and an existing system browser. The Docker-specific tests use the approved image ID from the environment. With no ID configured, browser checks cover the explicit unavailable state.

```powershell
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npm run test:browser
```

The controlled rollback browser case uses the alternate backend and demo ports to satisfy the isolated live-only fixture guard. Run the standard and controlled-regression checks separately to reproduce the five successful browser cases without rerunning readiness.

```powershell
docker --context desktop-linux build --pull=false --network none --platform linux/amd64 -f docker/validation.Dockerfile -t devrescue-validation:dashboard-v1 .
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:dashboard-v1
npm run test:browser -- --grep-invert 'readiness misconfiguration|restored configuration'
$env:DEVRESCUE_BROWSER_ROLLBACK = 'true'
try { npm run test:browser -- --grep 'readiness misconfiguration|restored configuration' } finally { Remove-Item Env:DEVRESCUE_BROWSER_ROLLBACK, Env:DEVRESCUE_SANDBOX_IMAGE_ID }
docker --context desktop-linux ps -a --filter 'label=devrescue.validation'
docker --context desktop-linux image rm devrescue-validation:dashboard-v1
```

Pinned additions are Tailwind CSS and its PostCSS integration 4.3.5, Recharts 3.11.3, react-is 19.3.1, Lucide React 1.94.0, the existing Socket.IO client 4.8.4 and contracts workspace, and Playwright 1.66.1 as a test-only dependency. The existing Next.js 16.5.3 and React/React DOM 19.3.1 remain pinned. Dependencies were installed with lifecycle scripts disabled. [Tailwind Next.js integration](https://tailwindcss.com/docs/installation/framework-guides/nextjs) · [shadcn/ui Tailwind v4 guidance](https://ui.shadcn.com/docs/tailwind-v4) · [Recharts React peer metadata](https://github.com/recharts/recharts/blob/main/package.json)

## Verification log

- `npm ls --depth=0` resolved the starting workspace. `npm test` passed all 65 baseline tests. `npm install` with `--ignore-scripts --no-audit --no-fund --save-exact` added pinned dashboard packages in the web workspace and Playwright at the root. It did not install browser binaries.
- The initial type check found the generic unknown response envelope was not assignable to its inferred payload. The browser client now validates the shared envelope first and then parses the route schema. The first lint pass identified an unused Lucide import, which was removed.
- `npm run build` first exited zero with 1,427 MiB available at launch. During a later low-memory period, a 256 MiB Node heap cap caused the API and web TypeScript checks to exit 134. After the developer freed memory, the available sample was 1,132 MiB. Both the final `npm run build` and `npm run typecheck` passed with a 512 MiB Node heap cap and one configured Next.js build worker. The final Next.js route is dynamic so the server can supply the non-secret API port at launch.
- The lightweight frontend run `npm exec -- vitest run apps/web/test/dashboard.test.ts` passed all seven tests at 450 MiB available. Its mocked transport tests cover authentication, invalid responses, idempotency and ambiguous outcomes. Additional checks verify projection of simulation receipts, approval eligibility and the distinction between missing and zero-valued probe measurements.
- The final serial `npm test` run passed 72 tests in eight files with zero failures or skips. `npm run db:verify` passed file-backed foreign-key, WAL abrupt-exit recovery, repeat migration, commit, rollback and reopen checks with SQLite 3.53.3. Available RAM before those checks was 819 MiB.
- Final ESLint, Prettier and `git diff --check` passed. `main` remained at `51c65fc`, with 31 tracked-change or new-file entries and zero staged files. The targeted secret pattern check and the frontend static bundle scan had no matches. Local `.env`, the alternate SQLite path and screenshot evidence are ignored by Git. No test listeners remained on the alternate ports.
- Read-only Docker inspection reported client and server version 29.7.2 and the already cached approved Node 24.19.0 Alpine base. The available installed Edge version was 159.0.4402.72. The observed free-memory samples included 729 MiB at entry, 575 MiB at an intermediate type check, and a later 218 MiB low point.
- The first Playwright launch could not bind port 3000 because Windows reserved ports 2960–3059. Read-only `netsh` output confirmed the reservation. The harness now uses ports 43920–43922 and did not modify Windows or Docker settings. The first test on the alternate ports reached the real operator dialog, then encountered a test locator that also matched Next.js's route announcer. The test now identifies the error inside the operator dialog.

### Real browser and Docker checks

I built `devrescue-validation:dashboard-v1` from the cached official Node Alpine base with `--pull=false --network none --platform linux/amd64`. The build succeeded at 974 MiB available without pulling an image. The resulting local image ID was `sha256:edc79d014fff080e32dd7376314d304610f5848e362cac814e9f7c81e59b8fcc`.

The first successful Edge run started with 1,153 MiB available and completed three tests with one worker. It exercised rejected and accepted operator authentication, keyboard dismissal, live Socket.IO reconnect and an actual monitoring REST refresh, fixture routing failover and exhaustion, desktop/tablet/mobile widths, light theme, and empty persistent browser credential storage. With real Docker it verified SCN-01 through explicit approval, three fresh healthy probes, and the recovered state after browser reload. SCN-03 executed in Docker and failed the candidate check, with approval disabled. It found zero remaining browser listeners, zero DevRescue validation containers and zero new browser-test temporary directories. Available memory after that run was 1,097 MiB.

The supplemental Edge run started with 870 MiB available. `npm run test:browser -- --grep 'readiness misconfiguration|restored configuration'` passed two tests with one worker. SCN-02 displayed the reproduced readiness failure in Docker and recovered after three healthy live probes. The isolated live-only regression scenario displayed restored configuration and an unhealthy service after a real Docker pass and explicit browser approval. Available memory afterward was 841 MiB. Both successful runs independently found zero lingering listeners on ports 43920–43922, zero DevRescue validation containers, and zero newly created browser-test temporary directories. Across the successful runs, five browser tests passed with zero failed or skipped.

The exact temporary validation image was removed and its tag returned zero matches. Three unrelated containers remained up. The cached official base remained available. Desktop overview, mobile monitoring, recovered-incident and rollback screenshots were captured directly from the running dashboard under the ignored `codex-evidence/local/phase-06/` directory. They use synthetic service data and fixture AI.

## Traceability

- AC-01 and AC-02 cover observable detection, evidence references, fixture diagnosis and typed candidate comparison.
- AC-03 and AC-11 cover the fixture gateway demonstration and local route evidence. Live account-level eligibility remains a separate authorized check.
- AC-04, AC-05 and AC-06 cover sandbox results, guarded approval, live verification and separate rollback outcomes.
- AC-07 covers persisted audit, bounded pagination, authoritative REST invalidation and reconnect.
- AC-08 covers local token handling, safe rendering and preserved request boundaries.
- AC-09 and AC-10 remain release gates for controlled container interruption, resource measurements and clean installation. A full clean Windows installation remains pending.
- AC-12 covers fixture provenance throughout browser diagnosis and audit. A genuine live result requires separate authorization and free-account verification.
