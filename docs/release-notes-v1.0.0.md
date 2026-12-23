# DevRescue v1.0.0 — Verified Incident Detection and Recovery

Proposed release for Windows x64 with Docker Desktop and Linux containers. The default is keyless fixture mode with ₹0 additional expenditure. Publication is pending.

- Correlates local health probes and logs, detects sustained failures and maintains an incident history.
- Presents typed, evidence-linked candidates with source labels. The isolated runner tests the failing baseline, candidate and regression checks.
- Requires human approval and exact revision checks before applying changes. Verifies live health and performs controlled rollback.
- Verified at the Phase 9 baseline with 83 tests, real Docker validation, a clean Windows rehearsal, a zero-finding local Trivy scan and [successful public CI](https://github.com/sasank1489/DevRescue/actions/runs/51262854623). The final documentation commit needs its own workflow run.

Follow the [Windows startup and exact Docker preparation commands](phase-09-release-deployment.md#install-and-run). npm dependencies, the pinned official Node image and signed Alpine updates are downloaded during preparation. The sandbox itself has no outbound network. Use the [demo](demo-script.md) to exercise the keyless workflow.

## Optional live provider verification

| Adapter | Implemented model and endpoint |
| --- | --- |
| Gemini | `gemini-3.1-flash-lite`, Google Generative Language `generateContent` |
| Groq | `openai/gpt-oss-20b`, Groq OpenAI-compatible chat completions |
| OpenRouter | `google/gemma-4-31b-it:free`, OpenRouter chat completions |

The adapters have mocked transport coverage. Deterministic fixture responses are separately labeled. A live provider request and account-level free eligibility remain unverified. Public request and token controls vary by account and provider. [Google limits](https://aistudio.google.com/docs/rate-limits) · [Groq limits](https://console.groq.com/docs/rate-limits) · [OpenRouter limits](https://openrouter.ai/docs/api_reference/limits)

To evaluate one live route, follow the [verified configuration checklist](phase-09-release-deployment.md#free-provider-readiness). The developer checks the exact model, account tier, rate and token limits and billing controls, then configures a key manually in ignored `.env`. With separate approval, allow at most one request on one verified route using sanitized synthetic evidence and the configured token cap. Check resulting account usage and cost, and disable the route unless eligibility remains established. No billing activation, paid fallback or quota evasion.

## Limitations

The app handles a controlled local target and typed configuration changes. The matched memory retest passed by 8 MiB after closing idle applications, with earlier failures preserved. Organizer confirmation of fixture-only eligibility is pending. The repository has no LICENSE file as reviewed.
