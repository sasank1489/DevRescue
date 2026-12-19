# DevRescue

DevRescue is a planned incident detection, diagnosis, and recovery tool for solo developers and small teams running services without dedicated on-call staff. It is a solo entry for the GeeksforGeeks × OpenAI Codex Hackathon.

When a service starts failing, developers often have to correlate scattered signals, make a change under pressure, and decide whether the service really recovered. DevRescue aims to tie those decisions to one incident record. It will correlate synthetic logs and health metrics, propose an evidence-linked configuration change, reproduce the failure and test the change in Docker, then ask an operator to approve applying the checked change to a local demo service. The timeline will record the health check after application and any rollback.

**Phase 2 architecture is ready for developer review.** The repository contains requirements, technical designs, an environment feasibility report, and evidence guidance. The application, integrations, release tests, performance measurements, and runnable release are pending.

## Planned MVP

- One local Node.js demo service, one operator, and three repeatable fixtures covering a timeout, a readiness misconfiguration, and a rejected recovery proposal.
- A Next.js dashboard and an Express backend with SQLite incident history and live Socket.IO updates.
- A zero-cost AI gateway with verified provider eligibility, bounded failover, quota tracking, circuit breakers, response validation, and caching. A labeled fixture mode supports a keyless demo.
- An isolated Docker check, explicit human approval, live health verification, and rollback on failed recovery verification.
- A clean local release for Windows with PowerShell and Docker Desktop/WSL2, with public source and authentic Codex evidence planned for submission.

## Project documents

- [Requirements](docs/requirements.md) and [scope, scenarios, and provider eligibility](docs/project-scope.md)
- [User stories](docs/user-stories.md) and [acceptance criteria](docs/acceptance-criteria.md)
- [Risk register](docs/risk-register.md) and [success metrics](docs/success-metrics.md)
- [Hackathon alignment](docs/hackathon-alignment.md) and [Codex evidence guide](codex-evidence/README.md)
- [System architecture and technical design](docs/architecture/README.md) and [Codex project instructions](AGENTS.md)

Implementation requires developer approval of Phase 2.
