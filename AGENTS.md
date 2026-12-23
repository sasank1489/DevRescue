# DevRescue Codex instructions

## Current authorization

Phase 10 covers final evidence, release preparation and publication review. Preserve the loopback process model and recovery guards. Prepare image inputs from trusted sources, build offline, and validate with the inspected image ID. Obtain developer approval before committing or pushing the final change set. Verify the full manually dispatched CI at the resulting commit and obtain separate approval before tagging or publishing. Competition submission requires separate authorization. Review the working tree and preserve existing edits. Consult the [Phase 9 release guide](docs/phase-09-release-deployment.md) and [final checklist](docs/final-submission-checklist.md).

## Project and boundaries

- Build a local tool that detects failures, links diagnoses to evidence, validates typed fixes in Docker, and verifies human-approved recovery. Preserve the [approved MVP](docs/project-scope.md), especially the approval, validation, rollback and idempotency guards.
- Use Windows PowerShell and npm workspaces on the pinned Node.js release. The approved stack is Next.js, React, TypeScript, Tailwind and shadcn/ui for the dashboard, Express and Socket.IO for the API, SQLite and Drizzle for persistence, and Docker for isolated validation. Use Vitest, Supertest, Playwright, Trivy and GitHub Actions at the relevant gates.
- Keep `apps/web` browser-safe, `apps/api` authoritative for persistence and recovery, and `apps/demo` independently runnable. Keep runtime schemas and types in `packages/contracts` with no Node-specific implementation, database access or credentials. Review generated migrations under `apps/api/drizzle`. Keep integration scripts, Docker assets, documentation and evidence in their designated directories.
- Use strict TypeScript with runtime schema validation at trust boundaries, explicit domain types, readable modules, and centralized safe errors. Reuse an existing contract before creating a second definition. Verify changes through their normal entry points.
- Bind control services to loopback. Keep operator and demo credentials separate. Treat logs, model responses and container output as untrusted. Exclude raw secrets, telemetry and evidence exports from Git. Only the developer configures real provider keys. Require verified free eligibility to enable live calls and preserve fixture/live provenance.
- Keep local hardware limits in view. Run builds, tests and scans serially, use a single browser worker, and avoid resident helpers or local model execution. Keep expenditure at zero. Use the pinned root lockfile and `npm ci` with lifecycle scripts disabled. Review new dependencies and avoid global packages or changes to host, WSL2 or Docker settings without approval.

## Checks and evidence

Run the checks relevant to the current slice. The [README](README.md) lists workspace commands. Use temporary databases and keyless synthetic data in tests. Trace outcomes to existing requirement and acceptance IDs. Browser tests, sandbox checks and Trivy remain release gates. Do not report CI success from local results.

Run `npm run security:credentials`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run db:verify` and `npm test` serially. Keep unreviewed materials under ignored `codex-evidence/local/`. Review screenshots visually and retain failed checks alongside their corrections. Label source, revision and scope for every preserved artifact.

Use developer-approved models and tool permissions. Prefer the lowest suitable available effort for routine work and reconsider it for architecture, security or persistent failures. Attribute developer-selected settings to the developer. Record runtime settings only when independently observed, and use `Not recorded` for missing metadata. Keep product AI routing separate from Codex settings. Capture real commands, failures and results following the [evidence guide](codex-evidence/README.md). Never fabricate execution, test counts, transcripts, screenshots or usage.

## Roadmap

1. Requirements and project scope
2. System architecture and technical design
3. Repository setup and backend foundation
4. AI gateway, provider failover, monitoring and incident detection
5. Root cause analysis, fix generation, Docker sandbox and recovery
6. Frontend dashboard and real-time integration
7. Security auditing and performance optimization
8. Automated testing, integration and technical review
9. Deployment and runnable release
10. Final Codex evidence pack and hackathon submission preparation
