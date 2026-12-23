# Hackathon submission draft

**DevRescue — Detect a local failure, validate the fix, and recover with approval.**

## Concise description

DevRescue gives solo developers an evidence-backed incident workflow. It detects sustained failures, proposes a typed configuration change, reproduces the fault in Docker, and asks the operator to approve the checked candidate. It verifies live health before declaring recovery, and records the outcome of a rollback if verification fails.

## Technical description

Changes during incidents are risky when logs, decisions and verification live in separate systems. DevRescue ties them to one revision-linked incident record. A provider-independent gateway bounds analysis work and labels its source. The API validates the proposal independently, then tests it against a failing baseline and an unaffected route. An operator approves the exact candidate, which is applied atomically against the expected revision. A rollback records both restoration and reported health. The keyless demo uses deterministic AI output with real probes, Docker and local recovery execution.

Next.js and Socket.IO provide the operator view. Express owns incident state and SQLite/Drizzle records changes. The independent synthetic service reproduces timeout and readiness faults. Docker isolates the checked candidate under fixed commands and resources. Codex helped shape requirements, implement the system and test it, trace an equal-timestamp SQLite defect in Linux CI, and remove unnecessary Node package tools from the validation image. The phase records retain developer-supplied settings and actual results, including failed memory samples.

83 tests passed. The release rehearsal verified 20 recoveries and five blocked candidates, with 5.917 s detection p95. The matched host peak was 7,160 MiB against 7,168 MiB. Local Trivy reported zero findings on the final Phase 9 image. [Verification summary](../codex-evidence/verification-summary.md)

- [Public source](https://github.com/sasank1489/DevRescue)
- [Codex Evidence Pack](https://github.com/sasank1489/DevRescue/tree/main/codex-evidence) (the complete Phase 10 version follows the approved push)
- [Quick start](../README.md#quick-start-on-windows-x64), [runnable release procedure](phase-09-release-deployment.md) and [demo script](demo-script.md)
- Published release URL pending approval and verification

The current scope is one synthetic local target. Account-level free eligibility and live provider execution are unverified. Future work includes longer-run resource characterization, an approved zero-cost live-provider verification and additional safe target profiles. The supplied brief permits a runnable release. The official event page describes submission of a working project and leaves fixture-only eligibility, the exact deadline and submission fields unresolved. Confirm those details with the organizers. [Official Build with Codex event page](https://www.geeksforgeeks.org/build-with-codex)
