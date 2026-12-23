# Phase 10 final preparation

Started 2026-12-23 at 11:44:46 +05:30, clean main at `b182e406fe5a3c43637b90f8e01d80cd1ab6fd7b`. GPT-6.2 Sol with Medium reasoning was developer-supplied. Runtime settings and usage totals were unavailable. Additional expenditure was ₹0.

## Prepared materials

The [README](../README.md) leads with the incident workflow, original dashboard and CI screenshots, measured outcomes, limitations and the Windows launch sequence. [AGENTS.md](../AGENTS.md) documents future verification, secrets and publication. The [demo](demo-script.md), [short and detailed submission text](hackathon-submission.md), [rubric review](hackathon-scoring-review.md), [proposed release notes](release-notes-v1.0.0.md) and [checklist](final-submission-checklist.md) are ready for developer review.

The [evidence index](../codex-evidence/index.md) maps ten phases to actual revisions, session sources, capability usage and verification. The Phase 8 and 9 manifests enumerate selected local evidence. Redactions and repository-relative coverage keys protect workstation paths. The original local files were retained. The original attached CI PNG was checked visually and copied without edits. It shows the public repository and CI result with browser chrome. Full GitHub log download returned HTTP 403. Public job API metadata independently confirms Foundation, the keyless Chromium check, and Trivy download verification, scan and critical gate succeeded at the Phase 9 revision. Full historical native session exports for Phases 8–9 were unavailable in the workspace. The records are labeled summaries of the conversation and observed evidence.

## Verification and scope

TypeScript, lint, formatting, SQLite, `git diff --check` and all 83 tests passed on unchanged executable application and Docker sources. Full and production audits returned zero findings. The final credential scan reviewed 215 text files with zero findings. The local link check resolved 344 relative paths or anchors across 55 Markdown files. The successful Phase 9 CI and local image report remain baseline evidence. Phase 10 does not claim a new full browser or Docker rehearsal. See [verification](../codex-evidence/verification-summary.md) for results and scope. Raw current execution output and candidate package files are under ignored `codex-evidence/local/phase-10/`.

## Publication gate

The local source package is a review candidate assembled from current source and reviewed documentation, excluding ignored runtime data. Its checksum is kept in a sidecar alongside the archive. After the final CI passes, archive the complete reviewed commit so the bundled documentation links to the complete evidence pack. Check the archived paths and compare executable sources with the verified candidate before publication. The candidate is not a published release.

```powershell
$verifiedCommit = git rev-parse HEAD
$zip = Join-Path $env:TEMP 'DevRescue-v1.0.0-source.zip'
git archive --format=zip --prefix=DevRescue/ --output=$zip $verifiedCommit
$digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $zip).Hash.ToLowerInvariant()
"$digest  $([IO.Path]::GetFileName($zip))" | Set-Content -LiteralPath "$zip.sha256" -Encoding ascii
```

1. Approve the reviewed documentation commit, suggested as `docs(release): finalize Codex evidence pack and hackathon submission materials`, and push it to the existing repository.
2. Dispatch the [existing workflow](https://github.com/sasank1489/DevRescue/actions/workflows/ci.yml) manually on the resulting main commit. Check the exact SHA, Foundation, Chromium, Trivy and the critical gate.
3. Obtain separate approval to create tag `v1.0.0` and publish the proposed release with the reviewed source archive and checksum. Verify the published URL and assets.
4. Confirm fixture-only eligibility and final rules with the organizer. No authoritative fixture-only allowance was located. Account-level free eligibility and live AI execution are still unverified. Submit only with separate authorization.

The repository has no tag or release created by this phase. The competition entry has not been submitted.

For manual publication after both approvals, open the repository's Actions tab, select Foundation CI, run the workflow on main, and verify the resulting SHA and both jobs. Then open Releases, choose Draft a new release, and create `v1.0.0` against that verified commit. Use the title from the [release notes](release-notes-v1.0.0.md) and attach the regenerated ZIP and SHA-256 sidecar. Review the draft before publishing and verify the downloads afterward.
