import { randomUUID, timingSafeEqual } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import { RuntimeSnapshot, z } from "@devrescue/contracts";
import type { ProbeResult } from "@devrescue/contracts";

const port = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().min(1024).max(65535));
const schema = z.object({
  DEMO_HOST: z.literal("127.0.0.1").default("127.0.0.1"),
  DEMO_PORT: port.default(3002),
  API_PORT: port.default(3001),
  DEMO_TOKEN: z
    .string()
    .regex(/^[A-Za-z0-9_-]{24,128}$/)
    .refine((value) => !value.startsWith("replace-with-")),
});
export function loadDemoConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = schema.safeParse(env);
  if (!parsed.success)
    throw new Error(
      "Invalid demo configuration fields: " +
        parsed.error.issues.map((issue) => issue.path.join(".")).join(", "),
    );
  return parsed.data;
}
type DemoConfig = ReturnType<typeof loadDemoConfig>;
type Logger = (event: {
  correlationId: string;
  code: string;
  ok: boolean;
  revision: number | null;
  epoch: number | null;
}) => void | Promise<void>;

export function createDemoApp(
  config: DemoConfig,
  readSnapshot: () => Promise<RuntimeSnapshot>,
  log: Logger = () => {},
) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    if (req.get("host") !== "127.0.0.1:" + config.DEMO_PORT || req.get("origin"))
      return res.status(403).end();
    const expected = Buffer.from("Bearer " + config.DEMO_TOKEN);
    const supplied = Buffer.from(req.get("authorization") ?? "");
    if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied))
      return res.status(401).end();
    next();
  });
  for (const leg of ["request", "ready", "regression"] as const) {
    app.get("/probe/" + leg, async (req, res) => {
      let result: ProbeResult;
      try {
        const snapshot = RuntimeSnapshot.parse(await readSnapshot());
        const dependencyMs =
          leg === "request" && (snapshot.scenario === "SCN-01" || snapshot.scenario === "SCN-03")
            ? 400
            : 0;
        const timedOut = dependencyMs > snapshot.config.requestTimeoutMs;
        if (dependencyMs) await delay(Math.min(dependencyMs, snapshot.config.requestTimeoutMs));
        const ok = !timedOut && (leg !== "ready" || snapshot.config.readinessMode === "accepting");
        result = {
          ok,
          epoch: snapshot.epoch,
          configRevision: snapshot.configRevision,
          code: ok ? "OK" : timedOut ? "REQUEST_TIMEOUT" : "READINESS_MISCONFIGURED",
        };
      } catch {
        result = { ok: false, epoch: null, configRevision: null, code: "RUNTIME_UNAVAILABLE" };
      }
      const correlation = req.get("x-correlation-id");
      await log({
        correlationId: z.uuid().safeParse(correlation).success ? correlation! : randomUUID(),
        code: result.code,
        ok: result.ok,
        revision: result.configRevision,
        epoch: result.epoch,
      });
      res.status(result.ok ? 200 : 503).json(result);
    });
  }
  return app;
}

const logMessages: Record<string, string> = {
  OK: "Synthetic probe passed",
  REQUEST_TIMEOUT: "Synthetic dependency exceeded the configured request timeout",
  READINESS_MISCONFIGURED: "Synthetic readiness configuration is misconfigured",
};

export async function sendProbeLog(config: DemoConfig, event: Parameters<Logger>[0]) {
  if (event.ok || event.epoch === null || event.revision === null || !logMessages[event.code])
    return;
  try {
    await fetch("http://127.0.0.1:" + config.API_PORT + "/internal/v1/logs", {
      method: "POST",
      headers: { Authorization: "Bearer " + config.DEMO_TOKEN, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(250),
      redirect: "error",
      body: JSON.stringify({
        id: randomUUID(),
        epoch: event.epoch,
        revision: event.revision,
        correlationId: event.correlationId,
        observedAt: new Date().toISOString(),
        code: event.code,
        severity: event.ok ? "info" : "warn",
        message: logMessages[event.code],
      }),
    });
  } catch {
    // The authenticated telemetry sink is best-effort and cannot determine probe health.
  }
}

export async function fetchSnapshot(config: DemoConfig) {
  const response = await fetch("http://127.0.0.1:" + config.API_PORT + "/internal/v1/runtime", {
    headers: { authorization: "Bearer " + config.DEMO_TOKEN },
    redirect: "error",
    signal: AbortSignal.timeout(1000),
  });
  if (!response.ok) throw new Error("Runtime snapshot is unavailable");
  return RuntimeSnapshot.parse(await response.json());
}
