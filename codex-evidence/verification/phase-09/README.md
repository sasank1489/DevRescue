# Phase 9 preserved verification

Selected original logs and JSON summaries were retained from the ignored Phase 9 evidence directory. Local paths are normalized or redacted where applicable. Coverage manifest keys are repository-relative. Workstation copies remain intact.

- [Automated suite](test.txt), [coverage](coverage.txt), [coverage summary](coverage-summary.json), [check status](check-status.txt)
- [Linux SQLite ordering](linux-sql-ordering.txt), six numbered monitoring regression logs, [incoming CI failure](ci-starting.json)
- [Initial local scan](trivy-summary.json), [final local scan](trivy-verified-summary.json), [scanner output](trivy-verified.txt), [image inventory](image-inventory.txt), [image identity](image-identity-final.txt)
- [Docker recovery sample](docker-release-sample.txt), [scenario summary](scenarios-summary.json), [sandbox edges](sandbox-edge.txt), [transients and launcher timings](process-transients.txt), [cleanup](cleanup-final.txt)
- [Browser standard](browser-standard.txt), [rollback](browser-rollback.txt), [memory retest](browser-memory-retest.txt), [keyless selection](browser-keyless-ci-selection.txt)
- [Initial host memory](host-browser.json), [rollback memory](host-rollback.json), [matched retest](host-browser-retest.json), [retest status](memory-retest-status.json)
- [Windows install](clean-install.txt), [build](clean-build.txt), [first launcher probe](release-launcher-check.txt), [credentials](credentials.txt), [full audit](audit-full.txt), [production audit](audit-production.txt)
- [Benchmark 1](benchmark-1.json), [2](benchmark-2.json), [3](benchmark-3.json)
- [Public successful CI job and step metadata](ci-success.json) and [unaltered developer screenshot](../../screenshots/phase-09/github-actions-success.png). Full logs API returned HTTP 403.
- [Detailed rehearsal, memory history and release procedure](../../../docs/phase-09-release-deployment.md)
