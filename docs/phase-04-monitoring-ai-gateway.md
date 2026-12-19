# Phase 4 monitoring and AI gateway

## Session

Started on 2026-12-19 at 13:57:13.8105930 +05:30 in the local Windows workspace. Branch `main` was clean at `eb41f4e`. The developer selected GPT-6.2 Sol with High reasoning effort. Those settings are developer-supplied. Runtime model and reasoning effort were not independently observed.

## Gateway operation and evidence

The backend has fixed HTTPS adapters for Gemini, Groq and OpenRouter and two deterministic in-process fixture adapters. The Phase 4 HTTP check accepts a fixture epoch and an optional ordered pair of script outcomes. Its request contains approved synthetic evidence identifiers, codes and states. It returns a validated acknowledgement with evidence IDs or an explicit `AI_UNAVAILABLE` result. Analysis, recommendations, commands and configuration changes remain outside this contract. The fixture endpoint has operator authentication, Origin and Host restrictions, an intake limit and durable idempotency receipts. There is no Phase 4 HTTP entry point for a live model call.

Each logical request is pinned to fixture or live mode. Priority is the registered route order. The gateway tries at most two distinct eligible routes, with a 15-second overall envelope and at most six seconds per send. A timeout, 429, transient error or invalid response can fail over. An invalid request stops the request early. Authentication or billing refusal fences the affected route pending newer verified account evidence. Retry-After is honored within a bounded range, with a conservative default if missing. Two consecutive route failures open a 30-second breaker. A persisted half-open lease admits one trial after cooldown. Cancellation aborts transport and all already reserved usage remains accounted for.

SQLite reserves a request and conservative token budgets before sends, in rolling minute and day windows. Provider usage and health persist across restarts. Unknown usage retains its reservation. Reported usage above the local estimate counts toward future windows and fences the affected route. These controls are local safeguards. Provider plan changes, model pricing, other clients and provider accounting still affect actual entitlement and billing. Keep each account free-only and dedicated to DevRescue before verification.

The provider projection carries fixed enums and opaque IDs, with no log text, files, links, user prompts, secrets or tools. A bounded stream reader rejects oversized responses at 16 KiB. Strict runtime validation accepts only acknowledgements that cite IDs in the sent evidence. Raw provider bodies and errors are discarded. Route and mode provenance, cache hits, safe outcomes and correlation IDs are recorded in SQLite. Cache keys cover the sanitized projection, route priority/model, schema and prompt versions, verification and quota settings, revision and epoch, and fixture script when applicable. The caches keep up to 64 in-process and 128 SQLite results with a default 10-minute TTL. Cache hits keep their producing mode and consume zero attempt quota.

## Public free-tier check

Checked official sources on **2026-12-19**. This establishes public candidate availability only. No account entitlement, model access, billing status or live response was verified for DevRescue. Live routes ship disabled.

| Candidate | Public finding |
| --- | --- |
| Gemini | The Gemini Developer API pricing page lists free text input and output for `gemini-3.1-flash-lite` on eligible free projects. AI Studio shows current per-project request and token limits. Supported regions and account requirements apply. Free-tier data handling differs from paid tiers. DevRescue restricts inputs to synthetic text, disables tools and grounding, and uses an `x-goog-api-key` header. [Pricing](https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite) · [Generate content](https://aistudio.google.com/docs/generate-content) · [Limits](https://aistudio.google.com/docs/rate-limits) · [Regions](https://aistudio.google.com/docs/available-regions) · [Terms](https://aistudio.google.com/docs/terms) |
| Groq | The Free Plan table lists `openai/gpt-oss-20b` at 10 RPM, 100 RPD, 8K TPM and 200K TPD. Limits apply at organization level and the console is authoritative for the account. The adapter uses bearer authentication, a bounded completion and the structured-output API. Confirm your country and account under Groq's eligibility and export terms. [Model](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Limits](https://console.groq.com/docs/rate-limits) · [API](https://console.groq.com/docs/openai) · [Policies](https://console.groq.com/docs/legal) |
| OpenRouter | `google/gemma-4-31b-it:free` has a public free listing. With no credit purchases, published free-variant limits are 20 RPM and 50 RPD. Use an unfunded account, exact model, bearer authentication, zero prompt/completion/request price caps and disabled automatic provider fallback. Free endpoint support for the requested structured format may vary. Check account eligibility, country and endpoint terms. [Model](https://openrouter.ai/google/gemma-4-31b-it:free) · [API](https://openrouter.ai/docs/api/reference/overview) · [Limits](https://openrouter.ai/docs/api_reference/limits) · [Routing](https://openrouter.ai/docs/guides/routing/provider-selection) · [Terms](https://openrouter.ai/terms) |
| Hugging Face | The current Inference Providers billing page lists no monthly inference credits for free users. No adapter is enabled. [Pricing](https://huggingface.co/docs/inference-providers/en/pricing) |

### Manual credential setup for a later live verification

1. **Gemini:** In [Google AI Studio API Keys](https://aistudio.google.com/api-keys), sign in from a supported region. Select or create an unbilled project on the Gemini Developer API free tier, confirm the candidate and project limits in AI Studio, and choose **Create API key**. Copy it privately into root `.env` as `GEMINI_API_KEY`. [Official key instructions](https://aistudio.google.com/docs/api-key)
2. **Groq:** In [GroqCloud Console](https://console.groq.com/), select the eligible Free Plan organization and confirm the exact model and limits. Open [API Keys](https://console.groq.com/keys), select **Create API Key**, and copy it privately as `GROQ_API_KEY`. [Official quickstart](https://console.groq.com/docs/quickstart)
3. **OpenRouter:** In [OpenRouter settings](https://openrouter.ai/settings/keys), sign in to an unfunded account, confirm the exact `:free` variant and availability, and create an API key without funding or connecting a paid provider. Save it privately as `OPENROUTER_API_KEY`. [Free-model guide](https://openrouter.ai/collections/free-models)
4. After verifying the plan, add a route in priority order to `AI_LIVE_ROUTES` in the backend-only `.env`. Use a stable local account label for that same provider project or organization. Supply the actual UTC verification time and an expiry no more than seven days later. Adjust every local cap to fit your confirmed provider limits, allowing for model and organization limits and total input plus output where combined. Keep `AI_LIVE_ENABLED=false` until a later authorized live test.

Example syntax for one Groq route, with **illustrative timestamps and local caps** that must be replaced with the verified account values:

```dotenv
AI_LIVE_ENABLED=false
AI_LIVE_ROUTES='[{"provider":"groq","model":"openai/gpt-oss-20b","enabled":true,"accountScope":"devrescue-org","freeConfirmed":true,"verifiedAt":"2026-12-19T08:00:00Z","expiresAt":"2026-12-20T08:00:00Z","budget":{"requestsPerMinute":2,"requestsPerDay":10,"inputTokensPerMinute":5000,"inputTokensPerDay":32000,"outputTokensPerMinute":1024,"outputTokensPerDay":5120}}]'
```

Use provider `gemini` with `gemini-3.1-flash-lite`, or `openrouter` with `google/gemma-4-31b-it:free`, for the other adapters. Setting the global flag to true after review allows eligible backend routes to be selected only by a later explicit live workflow. It does not change the Phase 4 fixture check, send a request at startup or verify a key. A later live smoke must record account evidence, actual spend/usage and response compatibility before eligibility is accepted for release.

## Monitoring and incidents

The backend runs a non-overlapping cycle with three fixed local probe legs. The default cadence is two seconds with a 1.5-second sample deadline, configured by `PROBE_INTERVAL_MS` and `PROBE_DEADLINE_MS`. It assigns a correlation ID to each sample and validates observed epoch, revision, status code and response schema. Status distinguishes confirmed demo failure, connection failure, timeout, invalid response, runtime or monitoring failure, and healthy results. Three consecutive, revision-matched samples with an approved target failure open one persisted `DETECTED` incident. Network/timeout/invalid-only samples do not qualify. Streaks survive short restarts, reset after a missed cadence or revision change, and attach observations to at most one open incident. Healthy probes record improvement without closing or verifying recovery.

SCN-01 uses a 400 ms deterministic dependency and a 100 ms request budget. SCN-02 deliberately misconfigures readiness and returns 503 while the service remains up. SCN-03 reuses the timeout fixture and leaves its ineffective candidate and sandbox checks for Phase 5. Authenticated activation and reset compare expected epoch, advance epoch and revision atomically and record a durable receipt. Reset closes a Phase 4 detected case as `CLOSED_BY_RESET` and preserves the earlier evidence. The demo's fixed local credential scopes log ingestion. Payloads are schema-checked, known credentials and bearer material are redacted, and matched logs are attached to probe evidence by correlation ID.

The repositories reuse the Phase 3 domain tables without editing the existing migration. Retention prunes old unlinked samples, caps unlinked history, and expires closed aggregates after seven days. It protects active evidence when the 50 MiB evidence-payload budget is reached, and leaves the remaining full database and WAL size measurements for release verification.

## Implemented endpoints and events

| Route | Function |
| --- | --- |
| `GET /api/v1/monitoring/status`, `GET /api/v1/monitoring/probes` | Latest persisted health and bounded recent probe pages. |
| `GET /api/v1/incidents`, `GET /api/v1/incidents/:id` | Paginated incidents and one incident snapshot. |
| `GET /api/v1/incidents/:id/evidence`, `GET /api/v1/incidents/:id/timeline` | Bounded audit and evidence views. |
| `GET /api/v1/providers/health`, `GET /api/v1/providers/usage` | Sanitized route states and attempt accounting. |
| `POST /api/v1/demo/activate`, `POST /api/v1/demo/reset` | Typed fixture changes with epoch and idempotency checks. |
| `POST /api/v1/ai/fixture-check` | Scripted offline gateway check. |
| `POST /internal/v1/logs` | Dedicated demo credential and bounded redacted ingestion. |

Operator routes use the local operator bearer token and strict loopback host. POST requests require the exact `WEB_ORIGIN`, JSON, and a UUID `Idempotency-Key`. The fixture-check body is `{"epoch":0,"script":["transient","success"]}`, replacing the epoch with the current demo value. Other script values are `timeout`, `rate_limit`, `invalid` and `success`.

Socket.IO sends `sync.ready` at every authenticated connection and emits `incident.changed`, `monitoring.changed` and `provider.changed` only after writes commit. These notices carry sequence/identity summaries, with REST remaining authoritative. On reconnect refresh the relevant REST snapshots and discard buffered notices up to their `snapshotSeq`. Dashboard rendering remains Phase 6.

## Reproduce locally

Use the existing workspace dependencies on Node.js 24.19.0. Start the services separately with the root environment or run the keyless verification below. The smoke runner supplies disposable local credentials, temporary SQLite storage, and alternate ports. It forces live mode off, activates and resets both synthetic faults, exercises a real Socket.IO reconnect, and checks fixture gateway audit provenance when it reopens SQLite.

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
```

## Verification and scope

| Check | Observed result |
| --- | --- |
| Starting state | `git status --short --branch` and `git log -1 --oneline` showed clean `main` at `eb41f4e`. `npm ls --depth=0` verified the installed workspaces and the WASM-based test tooling. The baseline `npm run typecheck` and `npm test` passed with 18 tests. |
| Public starting-commit CI | The public GitHub Actions job completed successfully, including Linux `npm ci --ignore-scripts` with the final Phase 3 lockfile. This run applies only to the starting commit. A full clean install on local Windows remains pending. Phase 4 changed neither the manifests nor lockfile and reused existing dependencies. [Foundation CI run](https://github.com/sasank1489/DevRescue/actions/runs/50465007122) |
| Static and database checks | TypeScript, lint and formatting completed successfully after resolving initial lint findings on monitor shutdown binding and the smoke script's monotonic clock import. `npm run db:verify` passed with SQLite 3.53.3. Existing migrations, package manifests and the lockfile remain unchanged. |
| Automated tests | 42 tests passed in 5 files, with zero failures and zero skips. The live wire-format, zero-cost admission and reported-charge cases used mocked transports. Fixture failover, quota, cache and monitoring tests used temporary SQLite databases. |
| Real backend and demo | Contracts, API and demo builds succeeded. Both SCN-01 and SCN-02 opened exactly one detected incident, attached matching logs and probe evidence, and preserved the closed incident through reset and Socket.IO reconnect. Additional failing samples produced no duplicate. Scripted failover succeeded in two attempts and explicit exhaustion stopped after two. SQLite reopen confirmed fixture-only gateway audit provenance. The processes and their listeners stopped and the temporary database was removed. |
| Resource and scope | Available host RAM samples ranged from 798 to 1108 MiB during command checks. These are snapshots, not peak benchmarks. Builds and tests ran serially. Docker stayed closed. No browser install, frontend production build, full security scan, live AI call or billing action was performed. |

The phase implements core FR-01/FR-02 and the offline path of FR-04, with real local evidence for AC-01 and fixture verification for AC-03. It advances FR-07/FR-08 and AC-07/AC-08/AC-11/AC-12 through the authenticated APIs, fixture provenance, reconnect, and tests. Live account verification, browser/dashboard behavior, full release measurements and the controlled SCN-03 sandbox scenario remain future gates.
