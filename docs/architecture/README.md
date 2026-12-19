# DevRescue architecture

Phase 2 designs the approved MVP for one local operator and one synthetic demo service. The application and release tests are planned. The [feasibility report](feasibility-report.md) records the checks run on the development host and distinguishes supplier compatibility claims from locally verified behavior.

| Area | Document |
| --- | --- |
| Components and end-to-end sequence | [System architecture](system-architecture.md) |
| Package layout and dependency selection | [Repository structure](repository-structure.md) |
| Storage and atomic change boundaries | [Database design](database-design.md) |
| HTTP and real-time synchronization | [API contracts](api-contracts.md) |
| Legal transitions and restart behavior | [Incident lifecycle](incident-lifecycle.md) |
| Eligibility, budgets, validation and failover | [AI gateway](ai-gateway.md) |
| Isolation, approval and rollback | [Sandbox and recovery](sandbox-recovery.md) |
| Trust boundaries and verification | [Security threat model](security-threat-model.md) |
| Local constraints and release measurements | [Resource budget](resource-budget.md) |
| Dependency-aware build and requirements mapping | [Implementation plan](implementation-plan.md) |
| Alternatives and decisions | [Architecture decisions](decisions.md) |

The [Phase 1 requirements](../requirements.md), [acceptance criteria](../acceptance-criteria.md), [scope](../project-scope.md) and [success metrics](../success-metrics.md) remain the release baseline. The local demo target reads configuration from one backend-owned SQLite row. Approval creates one durable recovery attempt, and applying or restoring the target configuration uses SQLite compare-and-set transactions. The backend verifies the revision the live demo actually used through independent probes. Provider access and Docker execution have separate boundaries. Fixture diagnosis is deliberately selected and remains labeled alongside actual local execution.
