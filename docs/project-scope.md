# Project scope

## MVP and exclusions

One operator uses one loopback-only installation, one synthetic Node.js demo service, a single active incident workflow, and one validation container at a time. The demo has a fixed set of probes and two allowlisted configuration fields. Express owns incident history and guarded recovery. SQLite via Drizzle stores bounded local state. Next.js, TypeScript, Tailwind CSS and shadcn/ui provide an incident list and detail page, with Socket.IO for timeline updates. Use Node.js, npm and PowerShell on the supplied Windows host with Docker Desktop and WSL2. Run the application processes on the host and use Linux containers for validation. Exact versions and component design belong to the architecture phase.

Build one real adapter from the eligible candidates if account checks pass. Add a second live route only if it can be verified within the time budget. Exercise automatic failover repeatably with two separately scripted fixture adapters, and label these runs as simulated. Use distinct fixture and live modes. When live routes are exhausted, keep the incident visible and record AI unavailability. The operator can start a separate labeled fixture run. A fixture response never appears as a live result.

Advanced scope covers a second monitored target, configurable rules, and additional verified free adapters. Optional scope covers redacted export and trends. Defer production deployment, public mutation endpoints, multi-tenant access, arbitrary code patches or scripts, generic container execution and broad telemetry integrations. Use a tagged runnable local release as the submission baseline, subject to organizer confirmation. No paid services or dependencies on Python, FastAPI, Ollama, Redis, MongoDB, or Elasticsearch.

## Demonstration scenarios

The fixture harness defines ground truth and records fault activation independently of the detector. Probes run every two seconds. Three consecutive failed probes open one incident. Additional failed probes append evidence without a duplicate. Reset after each run.

| ID | Fixture and signals | Expected decision and observable result |
| --- | --- | --- |
| SCN-01 | A local fixture dependency responds more slowly than the demo request budget. Logs report a timeout and the request probe records failed requests and latency. | Cite the timeout evidence and propose a bounded change to the request timeout. Reproduce the original failure in Docker, pass with the candidate, verify an unaffected endpoint, obtain approval, and observe three consecutive successful live probes. |
| SCN-02 | A demo configuration points readiness checks at an invalid logical mode. The process stays up while readiness returns 503 and logs report the invalid mode. | Cite the readiness evidence and propose a known good value for the readiness mode. Repeat the baseline, candidate, and regression checks in Docker, obtain approval, and observe three consecutive successful live probes. |
| SCN-03 | Replay SCN-01 with a syntactically valid timeout candidate that is intentionally too short. | Docker reproduces the fault and observes continued failure after the change. The timeline records the failed check, disables approval, and confirms that the live configuration was untouched. |

For dedicated negative tests, reject a passing candidate, attempt to apply a stale candidate, and introduce a controlled live-only service failure after applying an approved candidate. The last test exercises rollback and reports whether the restored configuration is still unhealthy. Use synthetic provider timeouts, rate limits, service errors, and invalid responses to demonstrate gateway behavior without consuming live quota.

## Provider eligibility

Phase 1 checked public provider documentation. Account eligibility, region, selected models, quotas and successful live requests remain unverified. Enable a route only after the developer supplies a key and verifies the account tier, model and endpoint, request and token budgets where applicable, reset window, and zero-cost configuration. Use one small synthetic request per candidate route, confirm the usage or billing view, and save only redacted evidence. Disable a route if cost, funding requirements or effective limits cannot be confirmed. A rejected route can be reconsidered if official terms and account checks support free usage.

| Provider | Public documentation finding | MVP disposition |
| --- | --- | --- |
| Google Gemini | A free developer tier exists for selected models. Limits vary by model and project and are visible in AI Studio. [Pricing](https://aistudio.google.com/docs/pricing) · [Rate limits](https://aistudio.google.com/docs/rate-limits) | Candidate. Use a confirmed free model on an unbilled project with synthetic evidence only. |
| Groq | Groq publishes a Free Plan rate-limit table and applies limits at the organization level. [Rate limits](https://console.groq.com/docs/rate-limits) | Candidate. Verify the free organization, model access, and limits. |
| OpenRouter | The documented no-purchase ceiling for eligible `:free` variants is currently 20 requests/minute and 50/day. The free router guide warns that including paid models in a fallback list incurs charges. [Free model routing](https://openrouter.ai/docs/cookbook/get-started/free-models-router-playground) · [Limits](https://openrouter.ai/docs/api_reference/limits) | Candidate. Explicitly allowlist a verified `:free` model, leave the account unfunded, and omit fallback overrides that could introduce paid models. |
| Hugging Face | The current Inference Providers billing page lists no monthly credits for free users and says extra usage requires a credit purchase. [Pricing and billing](https://huggingface.co/docs/inference-providers/en/pricing) | Disabled under the zero-cost constraint. Revisit only if official documentation and an account check establish a free route. |

## Solo delivery sequence

| Slice | Exit condition |
| --- | --- |
| 1. Architecture and feasibility | After approval, document decisions, check Docker/WSL2 and SQLite interoperability on the actual host, define the incident transitions and sandbox boundary, and add root `AGENTS.md` before implementation. |
| 2. Detection and timeline | Detect and persist SCN-01 from real local fixture telemetry, display it, and verify reload and reconnect. |
| 3. Recovery | Execute SCN-01 through real Docker validation, approval and live verification. Add stale, rejected, and rollback paths before broadening the UI. |
| 4. Diagnosis and failover | Add structured diagnosis with fixture responses and gateway tests. Run the free-route eligibility gate and add a live adapter if it passes. Complete SCN-02 and SCN-03. |
| 5. Release | Run serial browser and Docker tests, check security and resource budgets, rehearse the keyless demo from a clean checkout, and assemble the evidence and release. |

Use one browser worker, one sandbox job, a prebuilt small validation image, and no local model runtime. Defer the second live route, additional integrations, and optional UI before cutting verification or approval behavior. If the schedule is tight, finish SCN-01 and SCN-03 first and disclose any missing MVP release criteria. No calendar estimate is committed until the deadline and developer availability are known.

## Assumptions and open questions

| ID | Assumption or question | Resolution needed |
| --- | --- | --- |
| Q-01 | Confirm the official deadline, time zone, submission format, and whether the clean local release meets any reviewer-specific setup or demo guidance. | Before architecture or scheduling. |
| Q-02 | The provided Windows, Node.js, npm, Git, Docker and Compose versions are the target environment. Available disk space, WSL2 allocation, and SQLite packaging compatibility are unknown. | Measure during architecture feasibility. |
| Q-03 | Verify free provider accounts, region and model access. Confirm whether a fixture-only submission is acceptable if all live routes are ineligible. | Check public rules and test only after keys and safe settings are available. |
| Q-04 | Confirm the weekly development time available and any required submission demo length. | Before assigning dates. |
| Q-05 | Confirm accepted evidence export or screenshot formats, and whether the developer's Codex surface shows the selected model and configured reasoning effort. | Before relying on a capture workflow. |
| Q-06 | Verify public GitHub repository and GitHub Actions availability, and container image pull access from the review environment. | Before release rehearsal. |
