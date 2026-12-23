# DevRescue

DevRescue is a local incident detection, diagnosis, and recovery tool for solo developers and small teams running services without dedicated on-call staff. It is a solo entry for the GeeksforGeeks × OpenAI Codex Hackathon.

When a service starts failing, developers often have to correlate scattered signals, make a change under pressure, and decide whether the service really recovered. DevRescue ties those decisions to one incident record. It correlates synthetic logs and health metrics, proposes an evidence-linked configuration change, reproduces the failure and tests the change in Docker, then asks an operator to approve applying the checked change to a local demo service. The timeline records the health check after application and any rollback.

**Phase 6 adds the operator dashboard.** Use it to monitor the synthetic service, review diagnosis and Docker validation evidence, explicitly approve a checked change, and see the outcome of live verification or rollback.

## Windows runnable release

Use Windows PowerShell, Node.js `24.19.0`, and npm `11.17.0`. The default release uses keyless fixtures and generates distinct local credentials. Docker Desktop with WSL2 is required for real sandbox validation. See the [Phase 9 release guide](docs/phase-09-release-deployment.md) for image preparation, alternate ports, verification commands, and the current release status.

```powershell
npm ci --ignore-scripts
npm run init:release
$env:NEXT_TELEMETRY_DISABLED = '1'
npm run build
npm run start:release
```

Open [the local dashboard](http://127.0.0.1:3000) and enter the operator token from the ignored `.env`. Press Ctrl+C in the launcher terminal to stop the three services. The API initializes SQLite on first launch. For actual sandbox recovery, follow the pinned image preparation steps in the release guide.

## Local development

Use Windows PowerShell, Node.js `24.19.0`, and npm `11.17.0`. Docker is optional for running this foundation. Start with roughly 1 GiB free RAM for install and build, and run expensive checks serially.

```powershell
npm ci --ignore-scripts
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env. Set distinct local OPERATOR_TOKEN and DEMO_TOKEN values.
# Each token needs 24 to 128 letters, digits, underscores or hyphens.
$env:NEXT_TELEMETRY_DISABLED = '1'
npm run build
npm run db:migrate
npm run dev
```

`npm run dev` starts the built Express API and independent demo service. Press Ctrl+C to stop both. In a second terminal, run `npm run start -w @devrescue/web` and open [the local dashboard](http://127.0.0.1:3000). Connect with the operator token from `.env`. For dashboard development, `npm run dev:web` starts Next.js in development mode. API startup automatically applies reviewed migrations and seeds the fixed synthetic service. The optional migration command acquires the normal API listener and requires the API port to be free. Runtime state is ignored by Git under `.devrescue-local/`.

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/v1/health/live
Invoke-RestMethod http://127.0.0.1:3001/api/v1/health/ready
npm run typecheck
npm run lint
npm run format:check
npm run db:verify
npm run test:unit
npm run test:integration
npm test
```

The workspace layout is `apps/web`, `apps/api`, `apps/demo` and `packages/contracts`. Database migrations live in `apps/api/drizzle`. Tests live beside the apps and in `tests/`. Repository utilities are in `scripts/`, CI in `.github/workflows/`, and sandbox image and runner assets in `docker/`.

For endpoint auth, migration findings and local verification, see the [Phase 3 foundation report](docs/phase-03-foundation.md).

For synthetic controls, fixture failover, monitoring settings, and the manual free-provider setup, see the [Phase 4 report](docs/phase-04-monitoring-ai-gateway.md). The real-process check is `node scripts/smoke.mjs` after building contracts, API, and demo. It needs neither Docker nor provider credentials.

The [Phase 5 report](docs/phase-05-diagnosis-sandbox-recovery.md) describes approval, recovery, and restart reconciliation. Run `node scripts/recovery-smoke.mjs` for the Docker-independent diagnosis and proposal checks. Actual validation requires an inspected local image and developer confirmation that Docker Desktop is running.

The [Phase 6 report](docs/phase-06-frontend-dashboard.md) describes dashboard views, authentication, real-time behavior, and local browser verification. It includes alternate loopback startup commands for Windows port reservations. Stop services on those alternate ports before `npm run test:browser`.

The [Phase 7 report](docs/phase-07-security-performance.md) records the security review, dependency checks, bounded benchmarks and sandbox verification. Run `npm run security:credentials` to check workspace text files without printing matched values. Run `npm run benchmark -- --web` after a production build to measure the temporary local stack.

The [Phase 8 report](docs/phase-08-testing-review.md) tracks acceptance criteria, Docker and browser evidence, CI and Trivy findings, performance, and the remaining release gates.

## MVP scope

- One local Node.js demo service, one operator, and three repeatable fixtures covering a timeout, a readiness misconfiguration, and a rejected recovery proposal.
- A Next.js dashboard and an Express backend with SQLite incident history and live Socket.IO updates.
- A zero-cost AI gateway with verified provider eligibility, bounded failover, quota tracking, circuit breakers, response validation, and caching. A labeled fixture mode supports a keyless demo.
- An isolated Docker check, explicit human approval, live health verification, and rollback on failed recovery verification.
- A clean local release for Windows with PowerShell and Docker Desktop/WSL2, with public source and authentic Codex evidence planned for submission.

## Project documents

- [Requirements](docs/requirements.md) and [scope, scenarios, and provider eligibility](docs/project-scope.md)
- [User stories](docs/user-stories.md) and [acceptance criteria](docs/acceptance-criteria.md)
- [Risk register](docs/risk-register.md) and [success metrics](docs/success-metrics.md)
- [Hackathon alignment](docs/hackathon-alignment.md) and [Codex evidence guide](codex-evidence/README.md)
- [System architecture and technical design](docs/architecture/README.md) and [Codex project instructions](AGENTS.md)

Phase 10 requires explicit developer approval.
