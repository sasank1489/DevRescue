import { setTimeout as delay } from "node:timers/promises";
import type { ProbeLeg, RuntimeSnapshot } from "@devrescue/contracts";

export async function probeFixture(snapshot: RuntimeSnapshot, leg: ProbeLeg) {
  const dependencyMs =
    leg === "request" && (snapshot.scenario === "SCN-01" || snapshot.scenario === "SCN-03")
      ? 400
      : 0;
  if (dependencyMs) await delay(Math.min(dependencyMs, snapshot.config.requestTimeoutMs));
  if (dependencyMs > snapshot.config.requestTimeoutMs) return "REQUEST_TIMEOUT";
  if (leg === "ready" && snapshot.config.readinessMode !== "accepting")
    return "READINESS_MISCONFIGURED";
  return "OK";
}
