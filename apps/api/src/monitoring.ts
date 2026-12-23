import { randomUUID } from "node:crypto";
import { ProbeCode, ProbeResult } from "@devrescue/contracts";
import type { ProbeLeg, ProbeSample, RuntimeSnapshot } from "@devrescue/contracts";
import type { Config } from "./config.js";
import type { Database } from "./db/database.js";
import { recordSample } from "./telemetry.js";
import type { Publish } from "./events.js";
import { readBoundedJson } from "./bounded-json.js";

export async function runProbe(
  config: Config,
  snapshot: RuntimeSnapshot,
  leg: ProbeLeg,
  correlationId: string,
  signal: AbortSignal,
  transport = fetch,
): Promise<ProbeSample["legs"][number]> {
  const started = performance.now();
  const result = (
    outcome: ProbeSample["outcome"],
    code: ProbeSample["legs"][number]["code"] = null,
    observedRevision: number | null = null,
  ) => ({
    leg,
    outcome,
    code,
    observedRevision,
    elapsedMs: Math.max(0, Math.round(performance.now() - started)),
  });
  let response: Response;
  try {
    response = await transport("http://127.0.0.1:" + config.DEMO_PORT + "/probe/" + leg, {
      headers: { Authorization: "Bearer " + config.DEMO_TOKEN, "x-correlation-id": correlationId },
      signal,
      redirect: "error",
    });
  } catch {
    return result(signal.aborted ? "timeout" : "network");
  }
  try {
    const probe = ProbeResult.parse(await readBoundedJson(response, 2048));
    const code = ProbeCode.parse(probe.code);
    if (
      response.status === 503 &&
      !probe.ok &&
      code === "RUNTIME_UNAVAILABLE" &&
      probe.epoch === null &&
      probe.configRevision === null
    )
      return result("engine", code);
    if (probe.epoch !== snapshot.epoch || probe.configRevision !== snapshot.configRevision)
      return result("invalid", null, probe.configRevision);
    if (response.status === 200 && probe.ok && code === "OK")
      return result("healthy", code, probe.configRevision);
    if (
      response.status === 503 &&
      !probe.ok &&
      ((leg === "request" && code === "REQUEST_TIMEOUT") ||
        (leg === "ready" && code === "READINESS_MISCONFIGURED") ||
        (leg === "regression" && code === "LIVE_REGRESSION"))
    )
      return result("target_failure", code, probe.configRevision);
    return result("invalid");
  } catch {
    return result(signal.aborted ? "timeout" : "invalid");
  }
}

export function startMonitor(
  config: Config,
  db: Database,
  publish: Publish,
  onSample?: (correlationId: string) => void,
) {
  const shutdown = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let previousFault: boolean | undefined;
  const tick = async () => {
    const started = performance.now();
    const startedAt = Date.now();
    const correlationId = randomUUID();
    try {
      const snapshot = db.snapshot();
      const signal = AbortSignal.any([
        shutdown.signal,
        AbortSignal.timeout(config.PROBE_DEADLINE_MS),
      ]);
      const legs = await Promise.all(
        (["request", "ready", "regression"] as const).map((leg) =>
          runProbe(config, snapshot, leg, correlationId, signal),
        ),
      );
      // A real, revision-matched target symptom can qualify even if another leg is unknown.
      const outcome =
        legs.find((leg) => leg.outcome === "target_failure")?.outcome ??
        legs.find((leg) => leg.outcome !== "healthy")?.outcome ??
        "healthy";
      if (!shutdown.signal.aborted) {
        const changes = recordSample(
          db,
          snapshot,
          { startedAt, legs, outcome, failures: 0, successes: 0 },
          correlationId,
          Math.max(
            config.PROBE_INTERVAL_MS * 2,
            config.PROBE_INTERVAL_MS + config.PROBE_DEADLINE_MS + 250,
          ),
        );
        if (!changes) return;
        changes.forEach(publish);
        onSample?.(correlationId);
        previousFault = false;
      }
    } catch {
      if (!shutdown.signal.aborted && previousFault !== true)
        console.error(JSON.stringify({ event: "monitoring_engine_error" }));
      previousFault = true;
    } finally {
      if (!shutdown.signal.aborted)
        timer = setTimeout(
          () => {
            running = tick();
          },
          Math.max(0, config.PROBE_INTERVAL_MS - (performance.now() - started)),
        );
    }
  };
  running = tick();
  return async () => {
    shutdown.abort();
    clearTimeout(timer);
    await running;
  };
}
