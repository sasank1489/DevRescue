# Verification summary

| Check | Verified result |
| --- | --- |
| Phase 8 | 80 passed. Coverage by area and earlier failed release gates are documented in the [Phase 8 report](../docs/phase-08-testing-review.md). |
| Phase 9 | 83 passed. Coverage lines/branches were 94.01/82.78% detection, 94.14/81.33% gateway and 88.23/75.63% recovery. [Per-file summary](verification/phase-09/coverage-summary.json) |
| Actual recovery | 20/20 verified positive runs, 5/5 ineffective proposals blocked and controlled rollback preserving the unhealthy status. [Scenarios](verification/phase-09/scenarios-summary.json) |
| Performance and resource limits | Detection p95 5.917 s, 20 operator-initiated timeline renders with 55 ms p95, storage caps of 100 incidents and 50 MiB managed evidence. 7,621 MiB initial and 7,160 MiB matched host peaks against 7,168 MiB. [Phase 9 measurements](../docs/phase-09-release-deployment.md) |
| Remote CI | Run 51262854623 succeeded at `b182e40`. Public metadata confirms success of keyless Chromium checks, the Trivy checksum, scan and critical gate. Detailed log download was forbidden. [Public API record](verification/phase-09/ci-success.json) |
| Local security | Final Phase 9 Trivy scan reported zero findings. Phase 10 full and production npm audits reported zero findings. [Image evidence](verification/phase-09/trivy-verified-summary.json) |
| Phase 10 | Fresh suite on unchanged application code passed 83/83. Type checking and SQLite verification passed. [Final review](../docs/phase-10-final-submission.md) |

The final evidence commit, full CI at its SHA and release publication remain pending. No real provider requests were made.
