# Repository structure and dependencies

## Proposed layout

```text
DevRescue/
  AGENTS.md
  package.json                  private workspace root
  package-lock.json             one npm lockfile
  apps/
    web/                        Next.js app, shadcn components, API client
    api/                        Express, workers, SQLite and controllers
      src/
        http/
        monitoring/
        incidents/
        diagnosis/
        validation/
        recovery/
        db/
      drizzle/                  reviewed SQL migrations and metadata
      test/                     API and database integration tests
    demo/                       live service, pure fixtures and job runner
  packages/
    contracts/                  TypeScript wire schemas and safe config enums
  tests/
    e2e/                        Playwright scenarios and keyless launch fixtures
    sandbox/                    actual Docker job checks
  docker/                       fixed runner Dockerfile and build context
  scripts/                      PowerShell setup, smoke, reset and release tooling
  .github/workflows/            lightweight CI and release checks
  docs/                         approved scope and technical design
  codex-evidence/               reviewed session and verification artifacts
```

Use native npm workspaces `apps/*` and `packages/*`, all private. Use one root lockfile and `npm ci` in CI and release rehearsal. Pin direct dependencies and the Node/npm versions in project metadata at implementation. Run root scripts in explicit dependency order: build contracts, build demo and API, then build web. Prefer the available Node script runner and `tsc` output, with no monorepo orchestration layer. Keep tool and conditional dev dependencies local to the packages that use them. Test commands may orchestrate several workspaces from the root. A clean release script resolves ports, loads server-only environment and starts the three processes. Tests use isolated data directories and fixture-only configuration.

`packages/contracts` contains strict shared DTOs and allowed configuration types only. It must import no backend implementation, DB adapter, filesystem/env access or credentials. API owns persistence, approval, Docker and provider policy. Web imports the shared contracts and calls APIs. Demo and the sandbox runner share their service behavior through pure fixture code within `apps/demo`. The host uses a live backend snapshot and the container reads a bounded manifest. The Docker context contains only built demo/runner artifacts and required runtime dependencies, kept separate from SQLite, keys, source logs and evidence. Use Docker directly for one short-lived job. Compose is verified as installed and may remain unused.

## Selected dependency baseline

These pins were checked against public package metadata for Node and peer constraints where declared. They are selections for the first implementation install. Module imports, lockfile resolution, Windows binaries, tests and Next.js build are still implementation checks. Match related packages in the lockfile and review current advisories before the release install. [Compatibility observations and limitations](feasibility-report.md)

| Area | Selected versions or gate | Compatibility basis |
| --- | --- | --- |
| Runtime | Node.js `24.19.0`, npm `11.17.0` | Observed locally on Windows x64. [Node release](https://nodejs.org/en/blog/release/v24.19.0) |
| Web | Next `16.5.3`, React and React DOM `19.3.1`, TypeScript `5.9.3` | Next engine ≥20.9 and React/DOM peers accept React 19. React DOM requires React `^19.3.1`. TS meets the documented Next TypeScript floor. [Next manifest](https://raw.githubusercontent.com/vercel/next.js/v16.5.3/packages/next/package.json) · [React release](https://github.com/react/react/releases/tag/v19.3.1) · [TypeScript release](https://github.com/microsoft/TypeScript/releases/tag/v5.9.3) |
| Styling | Tailwind CSS and `@tailwindcss/postcss` `4.3.5`, shadcn CLI `4.24.1` at generation time | Use the Tailwind v4/React 19 shadcn path. CLI requires Node ≥20.18.1. Generated component dependencies are reviewed individually in implementation. [shadcn Tailwind guide](https://ui.shadcn.com/docs/tailwind-v4) · [Tailwind release](https://github.com/tailwindlabs/tailwindcss/releases/tag/v4.3.5) |
| API and schemas | Express `5.3.0`, Zod `4.6.7` | Express requires Node ≥18. Zod uses the TS 5.5+ supported compiler line. [Express package metadata](https://registry.npmjs.org/express/5.3.0) · [Zod documentation](https://zod.dev/) |
| SQLite | Built-in `node:sqlite`, Drizzle ORM and Kit `1.0.0-rc.6` subject to approval and smoke import | Node bundles the checked SQLite build. The RC engine accepts Node 24 and its published driver entry exposes `drizzle`. The stable `0.45.4` driver entry returned 404. Pin the RC pair after developer review and verify the actual import. [Drizzle SQLite driver guide](https://orm.drizzle.team/docs/sqlite/get-started-sqlite) · [RC driver entry](https://unpkg.com/drizzle-orm@1.0.0-rc.6/node-sqlite/index.js) |
| Realtime | `socket.io` and `socket.io-client` `4.8.4` | Match the versions and satisfy both Node engine requirements. [Server metadata](https://registry.npmjs.org/socket.io/4.8.4) · [Client metadata](https://registry.npmjs.org/socket.io-client/4.8.4) |
| Unit and integration tests | Vitest `5.1.2`, Vite `6.4.6`, Rollup WASM `4.71.1`, Supertest `7.3.2` | Vite 6.4 is within Vitest's supported range. The official Rollup WASM alias removes the test toolchain's dependency on blocked Windows DLLs. Match `@vitest/coverage-v8` to `5.1.2` when the coverage gate is added. [Phase 3 findings](../phase-03-foundation.md) · [Vitest metadata](https://registry.npmjs.org/vitest/5.1.2) · [Vite metadata](https://registry.npmjs.org/vite/6.4.6) · [Rollup WASM metadata](https://registry.npmjs.org/@rollup%2Fwasm-node/4.71.1) · [Supertest metadata](https://registry.npmjs.org/supertest/7.3.2) |
| Browser tests | Playwright Test `1.66.1` | Package requires Node ≥20. Download the revision-matched Chromium only after approval for implementation. [Playwright release](https://github.com/microsoft/playwright/releases/tag/v1.66.1) |
| Type packages | `@types/node` `24.19.5`, `@types/react` `19.3.4`, `@types/react-dom` `19.3.0`, `@types/express` `5.0.6`, `@types/supertest` `7.2.1` | Versions checked in public metadata, match runtime majors, and React DOM types accept React types `^19.3.0`. Verify generated UI peers and compile in the implementation gate. |
| Scanning | Trivy `0.77.0` | Release tag verified. Pin the CI binary and review release provenance and checksum at setup. [Trivy release](https://github.com/aquasecurity/trivy/releases/tag/v0.77.0) |
| Optional visuals | Recharts `3.11.3`, only if a chart is justified later | Metadata accepts React 19 and Node ≥18. No Recharts package in initial implementation baseline. [Recharts metadata](https://registry.npmjs.org/recharts/3.11.3) |

Use built-in `fetch` for gateway adapters and Node child processes for the fixed Docker controller. Select a small official Linux Node image, verify its installed runtime and pin the build image digest during the implementation gate. No Docker image was pulled for this design. CI uses standard GitHub-hosted runners on the public repository, modest logs/artifacts, no provider secrets, and no paid compute. [GitHub Actions usage](https://docs.github.com/en/actions/concepts/billing-and-usage)
