# Three-to-five-minute demo

Before presenting, run the [Windows quick start](../README.md#quick-start-on-windows-x64), prepare the pinned sandbox image and set its inspected local ID. Open the dashboard, authenticate privately, warm the synthetic service and keep one browser worker. Keep `AI_LIVE_ENABLED=false` and use the release-sized Docker and browser workload.

| Time | Dashboard action | Suggested narration |
| --- | --- | --- |
| 0:00–0:35 | Open Overview and Monitoring while the service is healthy. | “When a solo maintainer changes a failing service, the evidence, suggested change and actual outcome are often in different places. This timeline keeps them together.” |
| 0:35–1:15 | In Simulation Lab activate SCN-01. Open the detected incident and inspect its evidence. | “Three qualifying probes opened this incident. The logs and probes come from the real local demo process.” |
| 1:15–2:10 | Request fixture diagnosis and show the source and typed timeout proposal. Start sandbox validation. | “The diagnosis is labeled fixture output. Docker is actually reproducing the timeout, testing the exact proposed change, and checking an unaffected path.” |
| 2:10–2:45 | Review the passing result, confirm approval and wait for three healthy probes on the new revision. | “The approval applies only to this candidate. Recovery is recorded after the live checks.” |
| 2:45–3:45 | Reset and activate SCN-03, diagnose and validate. Show the failed candidate and disabled approval. | “An ineffective proposal stops here.” |
| 3:45–4:30 | Show the [rollback capture](../codex-evidence/screenshots/phase-06/rollback.png), [CI result](https://github.com/sasank1489/DevRescue/actions/runs/51262854623) and [evidence pack](../codex-evidence/README.md). | “Restoring the previous configuration can restore a faulty configuration. The app reports restoration and health separately. The release rehearsal verified 20 recoveries and five blocked candidates.” |

If resources are limited, demonstrate monitoring and fixture diagnosis keyless and show the existing [browser capture](../codex-evidence/screenshots/phase-06/recovery.png) and [actual Docker logs](../codex-evidence/verification/phase-09/docker-release-sample.txt) for the later steps. Label the captures as prior runs. No demo recording is claimed.

Independent checks after building and preparing the image:

```powershell
node scripts/smoke.mjs
$env:DEVRESCUE_SANDBOX_IMAGE_ID = docker --context desktop-linux image inspect --format '{{.Id}}' devrescue-validation:local
node scripts/recovery-smoke.mjs --docker
```
