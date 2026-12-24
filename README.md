# DevRescue

For the separate EC2 readiness branch, see the [single-instance AWS runbook](docs/aws-deployment.md) and [live AI verification](docs/live-ai-verification.md).

**Detect a failing service, test a recovery in isolation, and verify the result after approval.**

DevRescue is a local incident-response tool for solo developers and small teams. It connects health probes, correlated logs, a proposed configuration change, sandbox results, and the operator's decision in one incident timeline.

![DevRescue dashboard with monitoring and incident history](codex-evidence/screenshots/phase-06/overview.png)

## How recovery works

1. Three qualifying failures open one incident for the local synthetic service. Probe results and structured logs are retained as revision-linked evidence.
2. The AI gateway returns a probable cause and one typed configuration candidate. It checks model eligibility, budgets, response validity and provenance, with bounded failover. The default demo uses visibly labeled fixture responses.
3. A disposable Docker job reproduces the failing baseline, evaluates the exact candidate and checks an unaffected path. The sandbox uses a fixed image and command, a non-root user, no outbound network or host mounts, and enforced resource limits.
4. An operator reviews and explicitly approves the passing candidate. The API checks the revision before applying it, then waits for three healthy live probes. Failed verification restores the previous configuration and reports service health separately.

The Next.js dashboard uses TypeScript, Tailwind CSS, shadcn-style components and Socket.IO. Express owns the lifecycle and writes to SQLite through Drizzle. An independent Node.js demo service provides the controlled fault target. [Architecture](docs/architecture/README.md) · [Recovery screenshot](codex-evidence/screenshots/phase-06/recovery.png) · [Rollback screenshot](codex-evidence/screenshots/phase-06/rollback.png)

## Quick start on Windows x64

Use Windows PowerShell, Node.js `24.19.0`, npm `11.17.0`, and Docker Desktop with the WSL2 Linux engine for validation. Installation and image preparation require network access.

```powershell
npm ci --ignore-scripts
npm run init:release
$env:NEXT_TELEMETRY_DISABLED = '1'
npm run build
npm run start:release
```

Open [the local dashboard](http://127.0.0.1:3000). Get the operator token from the ignored `.env` in a local editor. The launcher starts three loopback processes and initializes SQLite. Press Ctrl+C to stop them. Follow the [pinned Docker image preparation](docs/phase-09-release-deployment.md#install-and-run) before testing a change in the sandbox.

| Scenario | What to show |
| --- | --- |
| SCN-01 | Sustained request timeout, validated timeout change, operator approval and verified recovery |
| SCN-02 | Readiness misconfiguration, passing typed correction and verified recovery |
| SCN-03 | Ineffective candidate fails validation and approval remains blocked |
| Controlled rollback | An approved change fails live verification. The prior configuration is restored while the service remains unhealthy. |

[Three-to-five-minute demo script](docs/demo-script.md) · [Windows release guide](docs/phase-09-release-deployment.md) · [Proposed v1.0.0 release notes](docs/release-notes-v1.0.0.md)

## Verified results

| Check | Result |
| --- | --- |
| Automated tests | 83 passed. Detection coverage 94.01% lines / 82.78% branches. Gateway 94.14% / 81.33%, recovery 88.23% / 75.63%. |
| Recovery | 20/20 successful SCN-01 and SCN-02 recoveries and 5/5 ineffective candidates blocked |
| Timing | 5.917 s detection p95. 55 ms timeline-render p95 over 20 operator-initiated transitions. |
| Container security | Local pinned Trivy scan reported zero findings. The public remote Trivy and critical gate steps passed at `b182e40`. |
| Host memory | An initial run peaked at 7,621 MiB. The matched retest after closing idle applications peaked at 7,160 MiB, just 8 MiB below the 7,168 MiB ceiling. |

[CI run with Foundation, Chromium and image audit](https://github.com/sasank1489/DevRescue/actions/runs/51262854623) · [Verification details](codex-evidence/verification-summary.md)

![Successful Foundation CI run at b182e40](codex-evidence/screenshots/phase-09/github-actions-success.png)

## Providers, scope and release status

Implemented adapters support Gemini, Groq and OpenRouter. Mocked transport tests and deterministic fixtures cover routing and response handling. Live execution and free account eligibility remain unverified. Keep fixture mode enabled for the demo. [Optional live verification procedure](docs/release-notes-v1.0.0.md#optional-live-provider-verification)

The release demonstrates one local synthetic service. Future work includes repeatable memory profiling and an explicitly approved free-account live smoke test. The v1.0.0 tag and release are pending approval and verification at the final commit. [Submission checklist](docs/final-submission-checklist.md)

[Codex Evidence Pack](codex-evidence/README.md) · [Requirements](docs/requirements.md) · [Acceptance criteria](docs/acceptance-criteria.md) · [Submission draft](docs/hackathon-submission.md)
