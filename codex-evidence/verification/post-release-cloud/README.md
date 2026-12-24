# Post-release cloud verification

These transcripts are from the December 24, 2026 development session on `codex/aws-ec2-readiness`, which started from `3b13544f72e4fceef44a7aedfc9c9ef27527f7c5`. The application tests ran before the publication review. The Windows workspace path was redacted and text whitespace normalized. Private environment files, the SQLite databases, raw session data and temporary verification programs remain local.

| Evidence | Scope |
| --- | --- |
| [Initial provider calls](live-ai-adapters.jsonl), [OpenRouter retry](live-ai-openrouter-retry.jsonl), [OpenRouter final attempt](live-ai-openrouter-final.jsonl) | Five synthetic transport checks, including all three unsuccessful OpenRouter attempts. |
| [Live Gemini recovery](live-ai-recovery.txt) | One actual Gemini diagnosis, real Docker validation, operator approval, live recovery and restart persistence. |
| [Fixture Docker verification](cloud-fixture-recovery.txt) | Three keyless scenarios and controlled rollback against Docker Desktop. |
| [Windows tests](cloud-windows-tests.txt), [Windows build](cloud-windows-build.txt), [production audit](cloud-audit-production.txt), [Edge checks](cloud-browser.txt) | Local Windows verification of the application. |
| [Ubuntu verification](cloud-ubuntu-verification.txt) | Clean install, Linux tests and build, Nginx configuration and disposable TLS/WebSocket rehearsal. The startup 502 responses were transient. The container received no host Docker socket and this was not an EC2 deployment. |

[Session summary](../../sessions/post-release-live-aws-session.md) · [Live AI verification](../../../docs/live-ai-verification.md) · [AWS runbook](../../../docs/aws-deployment.md)
