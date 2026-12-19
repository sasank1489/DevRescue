# User stories

| ID | Story | Requirements | Acceptance |
| --- | --- | --- | --- |
| US-01 | As a solo maintainer, I want one incident with the failing probe and correlated logs so I can begin triage when a service degrades. | FR-01, FR-02, FR-07 | AC-01, AC-07 |
| US-02 | As a maintainer, I want a probable cause with cited signals, uncertainty, and the exact proposed configuration change so I can judge whether it fits the failure. | FR-03, NFR-01 | AC-02, AC-08 |
| US-03 | As an operator with a zero-cost budget, I want timeouts and quota exhaustion handled automatically so I can keep investigating without unexpected charges. | FR-04, NFR-06 | AC-03, AC-11 |
| US-04 | As a maintainer, I want a candidate to reproduce and fix the failure in isolation while an unaffected path still works so I can judge its effect before approval. | FR-05, NFR-02 | AC-04, AC-09 |
| US-05 | As the operator, I want to review, approve, or reject the exact tested candidate so I control each local change. I want to see live health and restoration results in the same incident. | FR-06, NFR-01, NFR-04 | AC-05, AC-06, AC-08 |
| US-06 | As a maintainer, I want the timeline to catch up after reconnecting or restarting so I can recover from an interrupted session without repeating an apply. | FR-07, NFR-04 | AC-06, AC-07 |
| US-07 | As a reviewer, I want a keyless release with repeatable fixtures and visible result sources so I can tell what was simulated and reproduce local verification. | FR-08, NFR-03, NFR-05 | AC-09, AC-10, AC-12 |
