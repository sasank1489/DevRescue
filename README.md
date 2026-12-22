# DevRescue

DevRescue is a planned incident detection, diagnosis, and recovery tool for solo developers and small teams running services without dedicated on-call staff. It is a solo entry for the GeeksforGeeks × OpenAI Codex Hackathon.

When a service starts failing, developers often have to correlate scattered signals, make a change under pressure, and decide whether the service really recovered. DevRescue aims to tie those decisions to one incident record. It will correlate synthetic logs and health metrics, propose an evidence-linked configuration change, reproduce the failure and test the change in Docker, then ask an operator to approve applying the checked change to a local demo service. The timeline will record the health check after application and any rollback.

**Phase 5 adds evidence-bound diagnosis, isolated validation, explicit operator approval, and guarded recovery and rollback.** The Docker smoke demonstrated two verified recoveries, one blocked candidate, and one rollback that restored configuration while the service remained unhealthy. The incident dashboard remains Phase 6.

## Local development

Use Windows PowerShell, Node.js `24.19.0`, and npm `11.17.0`. Docker is optional for running this foundation. Start with roughly 1 GiB free RAM for install and build, and run expensive checks serially.

```powershell
npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Edit .env. Set distinct local OPERATOR_TOKEN and DEMO_TOKEN values.
# Each token needs 24 to 128 letters, digits, underscores or hyphens.
$env:NEXT_TELEMETRY_DISABLED = '1'
npm run build
npm run db:migrate
npm run dev
```

`npm run dev` starts the built Express API and independent demo service. Press Ctrl+C to stop both. To run them separately, use `npm run start:api` and `npm run start:demo` from the root in separate terminals. `npm run dev:web` starts the minimal web shell on loopback. API startup automatically applies reviewed migrations and seeds the fixed synthetic service. The optional migration command acquires the normal API listener and requires the API port to be free. Runtime state is ignored by Git under `.devrescue-local/`.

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

The workspace layout is `apps/web`, `apps/api`, `apps/demo` and `packages/contracts`. Database migrations live in `apps/api/drizzle`. Foundation tests live beside the apps and in `tests/unit`. Repository utilities are in `scripts/`, CI in `.github/workflows/`, and future runner assets in `docker/`.

For endpoint auth, migration findings and local verification, see the [Phase 3 foundation report](docs/phase-03-foundation.md).

For synthetic controls, fixture failover, monitoring settings, and the manual free-provider setup, see the [Phase 4 report](docs/phase-04-monitoring-ai-gateway.md). The real-process check is `node scripts/smoke.mjs` after building contracts, API, and demo. It needs neither Docker nor provider credentials.

The [Phase 5 report](docs/phase-05-diagnosis-sandbox-recovery.md) describes approval, recovery, and restart reconciliation. Run `node scripts/recovery-smoke.mjs` for the Docker-independent diagnosis and proposal checks. Actual validation requires an inspected local image and developer confirmation that Docker Desktop is running.

## Planned MVP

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

Phase 6 requires developer approval of Phase 5.
