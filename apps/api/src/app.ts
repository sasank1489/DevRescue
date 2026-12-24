import { randomUUID } from "node:crypto";
import express from "express";
import type { ErrorRequestHandler } from "express";
import { DEMO_ID, ProbeResult } from "@devrescue/contracts";
import type { Config } from "./config.js";
import { isLocalApiHost, isPublicApiHost } from "./config.js";
import type { Database } from "./db/database.js";
import { authorize, HttpError } from "./security.js";
import { actionsAllowed, phase4Routes } from "./phase4-routes.js";
import type { Publish } from "./events.js";
import { readBoundedJson } from "./bounded-json.js";
import type { Workflow } from "./recovery/workflow.js";

export const API_VERSION = "0.1.0";

export function createApp(
  config: Config,
  getDatabase: () => Database | undefined,
  publish: Publish = () => {},
  stop?: AbortSignal,
  getWorkflow?: () => Workflow | undefined,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.set({
      "X-Request-Id": requestId,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy": "default-src 'none'",
      "Referrer-Policy": "no-referrer",
    });
    res.on("finish", () => {
      if (
        config.LOG_LEVEL === "info" ||
        (config.LOG_LEVEL === "warn" && res.statusCode >= 400) ||
        (config.LOG_LEVEL === "error" && res.statusCode >= 500)
      )
        console.log(
          JSON.stringify({ event: "request_complete", requestId, status: res.statusCode }),
        );
    });
    if (
      !isLocalApiHost(req.get("host"), config) &&
      !(isPublicApiHost(req.get("host"), config) && req.path.startsWith("/api/v1/"))
    )
      return next(new HttpError(403, "FORBIDDEN", "Host is not allowed"));
    next();
  });
  app.use("/api/v1", (req, res, next) => {
    const origin = req.get("origin");
    if (origin !== undefined && origin !== config.WEB_ORIGIN)
      return next(new HttpError(403, "FORBIDDEN", "Origin is not allowed"));
    if (origin) res.vary("Origin").set("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS") {
      if (
        !origin ||
        !["GET", "HEAD", "POST"].includes(req.get("access-control-request-method") ?? "")
      )
        return next(new HttpError(403, "FORBIDDEN", "Preflight is not allowed"));
      res.set({
        "Access-Control-Allow-Methods": "GET, HEAD, POST",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, Idempotency-Key",
      });
      return res.sendStatus(204);
    }
    next();
  });
  const send = (res: express.Response, data: unknown) =>
    res.json({ data, requestId: res.locals.requestId });
  const requireDatabase = () => {
    const db = getDatabase();
    if (!db) throw new HttpError(503, "LOCAL_UNAVAILABLE", "Storage is unavailable");
    try {
      return db.snapshot();
    } catch {
      throw new HttpError(503, "LOCAL_UNAVAILABLE", "Storage is unavailable");
    }
  };
  const operator = authorize(config.OPERATOR_TOKEN, "operator", config.WEB_ORIGIN);
  app.get("/api/v1/health/live", (_req, res) => send(res, { status: "healthy" }));
  app.get("/api/v1/health/ready", (_req, res) => {
    requireDatabase();
    send(res, { status: "healthy" });
  });
  app.get("/api/v1/meta", operator, (_req, res) =>
    send(res, {
      name: "DevRescue",
      version: API_VERSION,
      sandboxConfigured: Boolean(config.DEVRESCUE_SANDBOX_IMAGE_ID),
      liveDiagnosisAllowed:
        config.AI_LIVE_ENABLED === "true" && config.AI_DIAGNOSIS_LIVE_APPROVED === "true",
    }),
  );
  app.get("/api/v1/demo", operator, async (_req, res) => {
    const snapshot = requireDatabase();
    let status = "unavailable";
    try {
      const response = await fetch("http://127.0.0.1:" + config.DEMO_PORT + "/probe/ready", {
        headers: { Authorization: "Bearer " + config.DEMO_TOKEN },
        signal: AbortSignal.timeout(1000),
        redirect: "error",
      });
      const probe = ProbeResult.parse(await readBoundedJson(response, 2048));
      if (probe.epoch === snapshot.epoch && probe.configRevision === snapshot.configRevision)
        status = response.ok && probe.ok ? "healthy" : "unhealthy";
    } catch {
      /* Demo can be unavailable while storage is ready. */
    }
    const database = getDatabase();
    const current = database?.snapshot() ?? snapshot;
    send(res, {
      serviceId: DEMO_ID,
      scenario: current.scenario,
      epoch: current.epoch,
      configRevision: current.configRevision,
      actionsAllowed: database ? actionsAllowed(database) : [],
      status: current.configRevision === snapshot.configRevision ? status : "unavailable",
    });
  });
  app.get(
    "/internal/v1/runtime",
    authorize(config.DEMO_TOKEN, "internal", config.WEB_ORIGIN),
    (req, res) => {
      if (Object.keys(req.query).length)
        throw new HttpError(400, "INVALID_INPUT", "Runtime does not accept parameters");
      res.json(requireDatabase());
    },
  );
  app.use(phase4Routes(config, getDatabase, publish, stop, getWorkflow));
  app.use((_req, _res, next) => next(new HttpError(404, "NOT_FOUND", "Route not found")));
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const safe =
      error instanceof HttpError
        ? error
        : error?.type === "entity.too.large"
          ? new HttpError(413, "INPUT_TOO_LARGE", "Request body is too large")
          : error?.type === "encoding.unsupported" || error?.type === "charset.unsupported"
            ? new HttpError(415, "UNSUPPORTED_TYPE", "Unsupported JSON encoding")
            : error?.type === "entity.parse.failed"
              ? new HttpError(400, "INVALID_INPUT", "Invalid JSON")
              : new HttpError(500, "INTERNAL_ERROR", "Unexpected local error");
    res.status(safe.status).json({
      error: { code: safe.code, message: safe.message, retryable: safe.status === 503 },
      requestId: res.locals.requestId,
    });
  };
  app.use(errors);
  return app;
}
