# DevRescue requirements

All requirements describe planned behavior. MVP requirements are release criteria except for the explicitly conditional live provider checks. [Scope](project-scope.md) defines the supported target and tier boundaries. [Acceptance criteria](acceptance-criteria.md) trace to every MVP requirement.

## Problem and users

Solo maintainers and developers on small teams often own both their application and its incident response. Logs, health checks, and fix attempts can tell different parts of the story, making it hard to choose a safe change and easy to declare recovery prematurely. The primary user is a developer investigating a failing local or demo service. Secondary users are small-team maintainers learning a recovery workflow and reviewers reproducing the hackathon demo. Production suitability remains outside this release.

DevRescue's value is a reviewable chain from a detected failure to tested recovery. A recommendation cites the evidence available during diagnosis, its safety and effect are checked in Docker, and the operator can review the exact candidate and see what happened after applying it. The same decision trail covers blocked and unsuccessful recovery.

## Functional requirements

| ID | Tier | Requirement |
| --- | --- | --- |
| FR-01 | MVP | Observe one registered local demo service through bounded structured logs and periodic health/request samples. Record correlated evidence with timestamps and identifiers. |
| FR-02 | MVP | Detect a sustained failed health/request probe through a deterministic rule. Persist a single incident per active fault and make the evidence available even when AI is unavailable. |
| FR-03 | MVP | Produce a structured probable cause, evidence references, stated uncertainty, and one proposed change from a typed, allowlisted set of demo configuration fields. Label the source and show the proposed before/after values. |
| FR-04 | MVP | Route analysis through a custom gateway. For each request, enforce verified free-route eligibility and quotas, limit attempts and time, handle rate limits and transient failure, isolate unhealthy routes with per-route circuit breakers, reject invalid responses, and cache validated results by sanitized input and analysis configuration. |
| FR-05 | MVP | Start one isolated Docker validation job on demand. Require the known failing baseline, an incident-specific post-change check, and an unaffected-path regression check before recording a candidate as passed. Bind the result to the exact candidate and target configuration revision. |
| FR-06 | MVP | Let the local operator approve or reject a passed candidate. Apply an approved candidate once to the allowlisted demo target only. Verify live health, restore the saved pre-apply state if verification fails, and distinguish restored state from restored health. |
| FR-07 | MVP | Provide an incident list and detail timeline with evidence, diagnosis source, proposed change, validation outcomes, approval and recovery outcomes. Deliver updates over Socket.IO and reload state after reconnect or restart. |
| FR-08 | MVP | Provide a repeatable keyless fixture mode, deterministic resets, and explicit provenance for simulated incidents, fixture AI responses, live AI responses, and actual Docker and local recovery outcomes. |
| FR-09 | Advanced | Add a second safe, local service target and configurable per-service detection rules. |
| FR-10 | Advanced | Add verified free provider adapters beyond the MVP live integration and configurable route order. Eligibility rules apply to each additional route. |
| FR-11 | Optional | Export a redacted incident summary for sharing and add a simple trend view. |

## Non-functional requirements

| ID | Tier | Requirement |
| --- | --- | --- |
| NFR-01 | MVP | Run with local operator access only, bind control services to loopback, and protect mutation endpoints with a local operator credential and origin checks. Keep provider keys server-side, treat logs and AI responses as untrusted input, and redact secrets before persistence, display, or provider calls. Send only approved synthetic evidence to providers. |
| NFR-02 | MVP | Run the sandbox as a non-root process with no outbound network, host mounts, credentials, or Docker socket. Use an allowlisted image, fixed checks, bounded disk/output and process resources, and cleanup on completion, timeout, or restart. Reject executable proposals and unsupported targets. |
| NFR-03 | MVP | Meet the warm-path detection and resource targets on the stated Windows/WSL2 host. Bound retention and concurrency. Use the [measurement protocol](success-metrics.md) for release verification. |
| NFR-04 | MVP | Keep incident decisions durable in SQLite. On restart or partial failure, surface interrupted operations and require reconciliation before a new apply. Prevent duplicate and stale applies. |
| NFR-05 | MVP | Run Vitest, Supertest, Playwright and Trivy in GitHub Actions on clean checkouts. Publish a reproducible clean local release and record its prerequisites, limitations, and test results. |
| NFR-06 | MVP | Keep costs at zero. Credentials are manually supplied, routes stay disabled until verified, and calls stop at a configured limit or when eligibility becomes uncertain. No paid fallbacks, billing activation, quota evasion, or paid hosting. |
