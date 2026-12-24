# Live AI verification

December 24, 2026. Starting revision `3b13544f72e4fceef44a7aedfc9c9ef27527f7c5` on the separate cloud branch. Only synthetic probe evidence was sent. Keys were present in the ignored, untracked root `.env` and were neither shown nor copied to evidence. Placeholder operator and demo tokens were replaced by two independent random secrets. The local app still starts keyless unless live mode is deliberately enabled.

| Route | Actual result | End-to-end latency | Reported input / output tokens |
| --- | --- | ---: | ---: |
| Gemini `gemini-3.1-flash-lite` | HTTP 200, valid gateway response and matching evidence ID | 1,600 ms | 90 / 56 |
| Groq `openai/gpt-oss-20b` | HTTP 200, valid gateway response and matching evidence ID | 513 ms | 234 / 68 |
| OpenRouter `google/gemma-4-31b-it:free` | HTTP 404 on the original transport and again with the catalog-supported token parameter. A final JSON-object compatibility attempt returned HTTP 429. | 606 / 875 / 960 ms | Unavailable |
| Gemini through DevRescue SCN-02 | Valid uncached live diagnosis and typed candidate. One live request. | 1,878 ms recorded in the gateway ledger | 641 / 308 |

**Total**: six inference HTTP requests, including three unsuccessful OpenRouter attempts. Reported tokens from successful calls were 965 input and 432 output, 1,397 total. Failed requests had no reported token usage. Gemini and Groq were developer-confirmed unbilled Free accounts, with official free listings for the tested models. OpenRouter was restricted to the exact `:free` model at zero maximum price without vendor fallback. The successful Gemini and Groq responses did not provide a cost amount. No charges were observed or enabled and no paid tests ran. Independent account balance reconciliation was unavailable. OpenRouter generation is unverified, and the route is disabled locally.

## Account controls and quota windows

- Gemini model and free pricing are public. The developer reported a Free project at 15 requests/minute, 250,000 input tokens/minute and 500 requests/day. Google documents a daily reset at midnight Pacific time. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) and [rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).
- Groq's Free organization limits are 10 RPM, 100 RPD, 8,000 combined tokens/minute and 200,000 combined tokens/day. The successful request exposed 100 and 8,000 in response headers, with remaining reset intervals of 14m24s for the request bucket and 3.074s for the token bucket at capture. Project-level request ceilings can be lower. Check the issuing project's Limits view before enabling sustained deployment; the successful one-request test does not establish those limits. [Groq rate limits](https://console.groq.com/docs/rate-limits) and [Groq projects](https://console.groq.com/docs/projects).
- OpenRouter's public catalog advertised the free endpoint with zero prompt and completion price when checked. The free maximum for accounts purchasing under $10 is 20 RPM and 50 RPD; availability and provider throttles can be lower. This run did not establish the account-specific reset time or a valid generation. Never infer inference reset from API-key-management reset rules. [Gemma free route](https://openrouter.ai/google/gemma-4-31b-it:free) and [OpenRouter limits](https://openrouter.ai/docs/api/reference/limits).
- DevRescue uses a persistent rolling 60-second and 24-hour reservation window regardless of calendar-reset conventions, observes upstream rate limiting and deadlines, and keeps fixture/live caches separate. The three configured priorities are Gemini, Groq, then OpenRouter. At most two attempts run per operation. With OpenRouter enabled, it can be selected when a higher-priority route is ineligible or in cooldown. An operation never tries all three.

## Live diagnosis and recovery

The isolated real-process smoke used fresh test credentials and a temporary SQLite database. It started the API and demo, authenticated Socket.IO, activated SCN-02, and found correlated probe and log evidence. The application received the live Gemini hypothesis and typed `readinessMode` candidate. The pinned Linux validation image reproduced the failed baseline, passed candidate and regression checks, exited 0 and was cleaned up. It ran with 512 MiB RAM, 1 vCPU and a 64-process cap. The authenticated test operator explicitly approved the validated candidate via the normal approval endpoint. Three fresh healthy probes verified applied revision 2. After an API and demo restart, the probe revision, incident timeline, correlated evidence and fixture cache persisted.

The result used the product workflow and real Docker. The approval came from the authorized scripted test operator. The live test ran one readiness diagnosis; it provides no statistical rate or availability guarantee.

The separate keyless Docker pass recovered SCN-01 and SCN-02, rejected the ineffective SCN-03 candidate without changing its revision, and completed controlled rollback. The rollback restored configuration revision 3 after revision 2 failed live verification, while service health remained unhealthy. All four sandboxes reported clean cleanup. The final DevRescue sandbox container listing was empty.

## Configuration and bounded reproduction

Keep provider keys in the server-side API environment file. Example route budgets below are deliberately conservative rather than advertised maxima. Set `verifiedAt` and `expiresAt` to real UTC timestamps after checking the accounts, with expiry at most seven days later. Keep account scopes stable across restarts and use the same SQLite database so prior quota use stays accounted for.

```text
AI_LIVE_ENABLED=false
AI_DIAGNOSIS_LIVE_APPROVED=false
AI_LIVE_ROUTES='[{"provider":"gemini","model":"gemini-3.1-flash-lite","enabled":true,"accountScope":"devrescue","freeConfirmed":true,"verifiedAt":"VERIFIED_UTC_ISO","expiresAt":"EXPIRES_UTC_ISO","budget":{"requestsPerMinute":2,"requestsPerDay":6,"inputTokensPerMinute":6500,"inputTokensPerDay":19000,"outputTokensPerMinute":1000,"outputTokensPerDay":3072}},{"provider":"groq","model":"openai/gpt-oss-20b","enabled":true,"accountScope":"devrescue","freeConfirmed":true,"verifiedAt":"VERIFIED_UTC_ISO","expiresAt":"EXPIRES_UTC_ISO","budget":{"requestsPerMinute":2,"requestsPerDay":6,"inputTokensPerMinute":6500,"inputTokensPerDay":19000,"outputTokensPerMinute":1000,"outputTokensPerDay":3072}},{"provider":"openrouter","model":"google/gemma-4-31b-it:free","enabled":false,"accountScope":"devrescue","freeConfirmed":true,"verifiedAt":"VERIFIED_UTC_ISO","expiresAt":"EXPIRES_UTC_ISO","budget":{"requestsPerMinute":2,"requestsPerDay":6,"inputTokensPerMinute":6500,"inputTokensPerDay":19000,"outputTokensPerMinute":1000,"outputTokensPerDay":3072}}]'
```

The normal launcher remains keyless with both global switches off. After eligibility and request budget are separately confirmed, the following smoke explicitly enables only Gemini for one diagnosis in a disposable process. It does not enable live AI on the normal launcher. Prepare the trusted image using the [Windows release guide](phase-09-release-deployment.md) before attempting Docker verification.

```powershell
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:local
node --env-file=.env scripts/recovery-smoke.mjs --docker --live-gemini
```

The Windows release, AWS prerequisites and managed operating procedures are documented separately. [AWS runbook](aws-deployment.md)

The [reviewed transcript extracts](../codex-evidence/verification/post-release-cloud/) include the provider responses' allowlisted metadata, live and keyless recovery, and local Windows and Ubuntu verification.
