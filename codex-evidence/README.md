# Codex Evidence Pack

Phase 1 provides the capture workflow and a blank [session template](session-template.md). The pack will grow from real development sessions. Link this planning work to its actual session and reviewed commit if those references can be captured.

## Capture and review

1. At the start of substantial work, record the date and time zone, lifecycle stage, requirement or scenario, task scope, and observed Codex model and configured reasoning effort. Record the source of each setting. If a setting is hidden or was missed, enter `Not recorded` and explain why. When settings change, capture each observed change and its trigger. Keep product gateway provider/model details distinct from Codex settings.
2. At the end, retain a redacted excerpt, screenshot, or export from an actual session. Record the prompt or a labeled summary, actions observed, files touched, commands actually run, and actual outcomes. For verification, retain a matching test result, workflow link, or demo artifact with source, timestamp and revision.
3. Record what the developer reviewed, accepted, revised or rejected. Link the relevant commit after it exists. If evidence is captured before a commit, use `Pending` until the hash can be looked up. Preserve original dates and label any later annotation with the date it was added.
4. Store only reviewed, sanitized records under `codex-evidence/`. Keep raw exports in an ignored local directory or outside the repository. Remove tokens, provider credentials, cookies, raw personal data, and private paths or URLs. Mark redactions visibly and preserve enough context to support the claim. Review the staged files before publishing.
5. Build an index for submission linking lifecycle stage, criterion, source artifact, reviewed commit and verification outcome. Include actual unsuccessful attempts and gaps when relevant. If no authentic source supports a claim, leave the claim out of the pack or identify it as unverified.

## Planned coverage

| Stage | Evidence to collect when performed |
| --- | --- |
| Requirements | Prompt and linked requirement or scope revisions plus developer feedback. |
| Architecture | Decision record, investigated uncertainty, model and effort choice, and the first reviewed `AGENTS.md`. |
| Implementation | Small reviewed diffs with observed Codex actions and the requirement or scenario they address. |
| Verification and debugging | Executed commands and observed results, failed checks and resolution if observed, security review, and fixture versus live source labels. |
| Release | Public commit links, CI artifacts, measured results, clean checkout run and tagged release. |

Use the [scoring and submission mapping](../docs/hackathon-alignment.md) for the final index. Capture only work that occurred. Leave a setting unknown when the source does not expose it and report missing measurements as pending.
