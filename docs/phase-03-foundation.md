# Phase 3 foundation

## Session and scope

Started on 2026-12-19 at 13:06:05 +05:30 on the local Windows workspace. The clean starting branch was `main` at `c84821c`. The developer selected GPT-6.2 Sol with Medium effort. These are developer-supplied settings. Corresponding runtime settings were not independently detected. This report records actual work and is separate from the developer's session evidence.

## Compatibility

Node `24.19.0` reported bundled SQLite `3.53.3`. Public npm metadata still identified Drizzle ORM `0.45.4` as stable. Phase 2 verified that package lacked the published built-in SQLite driver entry. The conditionally approved `drizzle-orm` and `drizzle-kit` pair `1.0.0-rc.6` was selected after the file-backed gate passed, retaining `node:sqlite` and avoiding a native addon build. The gate uses a temporary directory and removes it after execution.

The gate imported Drizzle on Windows, ran a test migration twice with one history row, confirmed a foreign-key failure, exercised transactions and reopened the file. A separate child with auto-checkpoint disabled left an actual WAL at exit. Reopening retained its committed row and discarded the uncommitted row. This verifies SQLite storage behavior under that controlled process exit. The incident and recovery workflow has no implemented crash reconciliation yet.

The reviewed initial migration creates the 14 approved domain tables and their indexes. The driver adds a migration metadata table. Startup performs a quick check, uses foreign keys and WAL with full synchronization, takes an SQLite backup before applying a pending migration to an existing file, and seeds one deterministic synthetic service. Evidence and cache records have bounded payload constraints, and the cache has an expiry index. Retention scheduling, quota ledgers and cross-record business transitions belong to later phases.

## Implemented interfaces

| Surface | Route | Behavior |
| --- | --- | --- |
| API | `GET /api/v1/health/live` | Process liveness. |
| API | `GET /api/v1/health/ready` | Checks the actual persisted runtime snapshot and returns 503 when it is unavailable. |
| Operator API | `GET /api/v1/meta` | Name and version. |
| Operator API | `GET /api/v1/demo` | Durable demo snapshot plus bounded live readiness check, with an empty action list. |
| Internal API | `GET /internal/v1/runtime` | Fixed typed snapshot with a separate bearer credential. |
| Demo | `GET /probe/request`, `GET /probe/ready`, `GET /probe/regression` | Read the current backend snapshot and report its actual revision. Controlled fault simulation remains planned. |
| Socket.IO | `/socket.io` | Host, origin and operator credential checks followed by `sync.ready`. |

Services listen on literal loopback. The API authenticates privileged reads, checks explicit origins, caps JSON bodies at 16 KiB, and has HTTP timeouts, security headers, generated request IDs and centralized safe error envelopes. Structured logs use allowlisted event fields rather than request bodies, headers or exception text. There are no operator mutation routes or incident events in this phase.

## Hardware and Docker

The phase began at about 744 MiB of free host memory. Later samples reached about 969 MiB before Docker and 155–184 MiB during clean installation. Docker client and server were both `29.7.2`. A single run of the existing 25.9 kB `hello-world:latest` image completed with `--pull=never`, `--network none`, 32 MiB, 0.25 CPU, a 16-process cap, non-root user, no new privileges, dropped capabilities, read-only root and automatic removal. The image prints generic pull instructions, but this command forbids pulling. No full validation sandbox or release resource benchmark was performed.

## Selected dependencies

- Runtime and contracts: Express `5.3.0`, Socket.IO `4.8.4`, Zod `4.6.7`, Drizzle ORM and Kit `1.0.0-rc.6`, Next.js `16.5.3`, and React/React DOM `19.3.1`.
- Tooling: TypeScript `5.9.3`, Vitest `5.1.2`, Vite `6.4.6`, Rollup's official `@rollup/wasm-node` `4.71.1` under the `rollup` alias, Supertest `7.3.2`, Socket.IO test client `4.8.4`, ESLint `10.17.0`, `@eslint/js` `10.0.1`, typescript-eslint `8.57.0`, and Prettier `3.8.1`. Type declarations are pinned in the workspace manifests.
- The clean `npm ci --ignore-scripts --prefer-offline --no-audit --no-fund` run installed 279 packages before the Vite correction. Browser downloads, Tailwind and shadcn/ui styling, and live-provider SDKs are deferred.

The first lint-tool install flagged ESLint 9 as deprecated. Its supported replacement and the regenerated lockfile passed the clean install. The first database gate asserted against the outer Drizzle error message, and the second compared the wrapped error object too strictly. The passing gate checks the SQLite foreign-key error code in the cause. Initial TypeScript errors from Drizzle's tuple requirement and Zod default input types were corrected without changing the storage engine or the accepted configuration values.

Vitest could not start with Vite 8 because Windows Application Control blocked the installed Rolldown binding even in the ordinary local environment. Vite 6.4.6 is within Vitest's supported range and removes Rolldown. Windows also blocked native Rollup, so the workspace uses its official same-version WebAssembly distribution for the test toolchain. npm retained the same-version native package until the lock was resolved in an isolated workspace. Generating Linux x64 lock metadata supplied a transitive optional package that Windows-only resolution omitted. No Windows security setting was changed. The restricted execution environment also denied localhost connections with `EACCES`, so the loopback tests use the permitted ordinary local execution environment.

## Verification and traceability

| Command | Observed outcome |
| --- | --- |
| `npm run db:verify` | Exit 0. Windows driver import, SQLite WAL replay after child exit, migration idempotency, FK enforcement, commit and rollback, and persistence passed. |
| `npm run db:generate` | Exit 0. Drizzle Kit generated the initial SQL migration and schema snapshot. |
| `npm run typecheck`, `npm run lint`, `npm run format:check` | Exit 0 after typing Engine.IO middleware, declaring Node globals for lint, and letting the smoke script report cleanup errors without throwing from `finally`. |
| `npm run build -w @devrescue/api`, `npm run build -w @devrescue/demo`, `npm run build -w @devrescue/web` | Exit 0 for each, with one Next.js build worker. The contracts package was built by the typecheck, test and migration commands. |
| `node scripts/smoke.mjs` | Exit 0 in the ordinary local environment. Both compiled services started, actual HTTP liveness/readiness and demo probes responded, and both processes exited cleanly with their temporary database removed. |
| `npm test` | Exit 0 with 3 files and 18 tests passed, 0 failed, 0 skipped using WASM Rollup. The suite includes Socket.IO credentials and an unexpected WebSocket origin. |
| `npm ci --dry-run` (Windows and Linux x64 targets) | Exit 0 on both targets with the final lock. The WASM alias was actually installed and tested through `npm install`. The full clean install preceded the WASM change. |
| `git diff --check`, `git check-ignore` and credential pattern review | No whitespace errors or matching credential patterns. Environment files, SQLite state and generated output are ignored. |

This is progress toward FR-01, FR-07 and NFR-01/NFR-04/NFR-05, especially AC-08 access control and AC-10 CI prerequisites. AC-01 incident detection, AC-07 dashboard synchronization, AC-06 workflow reconciliation and the complete AC-10 release rehearsal remain future checks. Remote CI, browser suites, a full sandbox, live AI and performance acceptance were not run.
