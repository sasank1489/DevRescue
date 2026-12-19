# Hackathon alignment

The weights and submission requirements below come from the project brief. Confirm the organizer's submission details before release. The work and evidence listed here are planned.

| Criterion | Weight | Development activity | Evidence to retain |
| --- | --- | --- | --- |
| Lifecycle Coverage & Depth | 30% | Use Codex across requirements, architecture decisions, feature work, testing, debugging, security review and release preparation. Carry scenario and requirement IDs from the plan into verification. | Requirement and acceptance revisions, architecture decision records, representative session captures and review outcomes, a genuinely failed check and its resolution if one occurs, and the tagged release rehearsal. |
| Codex Capability Use & Fit | 25% | Use Codex for structured planning, scoped edits, repository inspection, test execution, and review of the sandbox, approval and quota boundaries. Keep the developer responsible for accepting changes and authorizing release. | Redacted prompts and observed Codex actions with linked diffs, outputs and developer decisions. Use scenario IDs to show how the contributions fit DevRescue. |
| Model & Reasoning-Effort Discipline | 20% | Choose an available model and effort according to scope and risk. Start with the lowest suitable available setting for routine work. Consider higher effort for cross-component state transitions, isolation or persistent failures when the task warrants it. | Actual model and configured effort as shown in the tool, plus the choice rationale, any observed change, its trigger, and review or verification outcome. Record unavailable metadata explicitly. |
| Working Result & Engineering Craft | 15% | Deliver a tested keyless local release with isolated validation, explicit approval, post-apply health checks, rollback, and bounded gateway behavior. Smoke-test verified free routes when available. | CI and Trivy runs, clean checkout rehearsal, measured detection and resource results, coverage reports, and actual demo outcomes. Label simulated gateway runs and live results. |
| Problem Worth Solving & Originality | 10% | Demonstrate how a solo maintainer goes from a specific symptom through evidence, a safe candidate, a reviewable approval, and an observed outcome. Include a rejected candidate. | Brief user/problem rationale, two failure types, the failed validation trace, and a demo showing which decision each piece of evidence supports. Use actual user feedback if collected. |

## Submission deliverables

| Deliverable | Planned completion check |
| --- | --- |
| Public GitHub repository | The developer reviews and commits completed slices as they occur, then verifies public access to the source and genuine incremental history. |
| Root `AGENTS.md` | Add in the approved architecture slice before implementation. Document the actual Codex configuration that can be observed, project instructions, permissions and security boundaries, run/test commands once known, and evidence expectations. |
| Codex Evidence Pack | Use the [evidence guide](../codex-evidence/README.md) for provenance, developer review, and real settings. Submit redacted session-backed records linked to revisions and verification artifacts. |
| Live URL or clean runnable release | Plan a clean local release. Verify the chosen tag on Windows/PowerShell with Docker Desktop/WSL2 and no provider keys. Publish setup, reset and demo steps, supported versions and limitations. |
