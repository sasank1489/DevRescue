# Hackathon rubric self-review

Weights are from the supplied project brief. This is a self-assessment. Official judging and ranking are unavailable.

| Criterion | Weight | Evidence and strength | Gap and judge focus |
| --- | ---: | --- | --- |
| Lifecycle coverage and depth | 30% | [Ten-phase matrix](../codex-evidence/lifecycle-matrix.md) follows requirements through deployment preparation. The [Phase 8 acceptance matrix](phase-08-testing-review.md#verification-matrix) connects outcomes and remaining gates. | Native session metadata is incomplete. Show the Linux failure at `39d3b59`, the correction at `b182e40`, and the corresponding release evidence. |
| Codex capability use and fit | 25% | [Capability review](../codex-evidence/capability-usage.md) links repo inspection, targeted edits, real test tools, Docker and public CI verification to concrete outcomes. | Some older records are summaries. Show the original CI artifact and committed differential evidence instead of claiming unobserved capabilities. |
| Model and reasoning discipline | 20% | [Model log](../codex-evidence/model-reasoning-log.md) records developer provenance, higher effort on lifecycle and security, and Medium on foundation and final curation. | No independently observed runtime usage totals. Retain original setup/session evidence if independently available. |
| Working result and craft | 15% | [Verification](../codex-evidence/verification-summary.md) covers 83 tests, CI, a clean rehearsal, 20 real recoveries and five blocked candidates. | Memory retest passed with an 8 MiB margin. Show the matched and failed samples. Publication and final-commit CI remain gated. |
| Problem originality | 10% | [Scenario definition](project-scope.md#demonstration-scenarios) illustrates how evidence, candidate identity, approval and live health connect. Separate configuration restoration from restoration of health. | Only synthetic targets and no adoption metrics. Demonstrate SCN-03 and the genuine rollback evidence. |
