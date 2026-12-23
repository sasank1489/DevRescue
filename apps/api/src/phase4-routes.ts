import { json, Router } from "express";
import type { Request, Response } from "express";
import {
  DEMO_ID,
  Digest,
  FixtureOutcome,
  IncidentId,
  IncidentState,
  ProbeCode,
  StructuredLog,
  z,
} from "@devrescue/contracts";
import type { Config } from "./config.js";
import type { Database } from "./db/database.js";
import { authorize, HttpError } from "./security.js";
import { activeIncident, ingestLog, latestProbe } from "./telemetry.js";
import {
  readReceipt,
  saveReceipt,
  simulation,
  SimulationActivation,
  SimulationReset,
} from "./simulation.js";
import { Gateway } from "./ai/gateway.js";
import { fixtureAdapters, loadLiveAdapters } from "./ai/providers.js";
import { snapshotSeq } from "./events.js";
import type { Publish } from "./events.js";
import type { Workflow } from "./recovery/workflow.js";
import { resettable } from "./recovery/domain.js";

const PATH = "/api/v1/ai/fixture-check";
const id = z.uuid();
const epoch = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const fixtureCheck = z.strictObject({
  epoch,
  script: z.tuple([FixtureOutcome, FixtureOutcome]).default(["success", "success"]),
});
const empty = z.strictObject({});
const count = (max: number, defaultValue: number) =>
  z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .default(String(defaultValue))
    .transform(Number)
    .pipe(z.number().int().max(max));
const cursor = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[A-Za-z0-9_-]+$/)
  .optional();
const keyset = z.tuple([epoch, id]);
const time = (value: unknown) => new Date(Number(value)).toISOString();
type DbRow = Record<string, unknown>;
const parseBody = json({ limit: "16kb", strict: true, inflate: false });
const incidentProjection = `SELECT i.*,
  (SELECT occurred_at FROM audit_events WHERE incident_id=i.id ORDER BY seq DESC LIMIT 1) AS latest_activity,
  (SELECT json_extract(payload,'$.revision') FROM audit_events
    WHERE incident_id=i.id AND type='incident.detected' ORDER BY seq LIMIT 1) AS detected_revision,
  (SELECT count(*) FROM evidence WHERE incident_id=i.id AND kind='log') AS log_count,
  (SELECT count(*) FROM evidence WHERE incident_id=i.id AND kind='probe') AS probe_count
  FROM incidents AS i`;

function parse<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const decoded = schema.safeParse(value);
  if (!decoded.success) throw new HttpError(400, "INVALID_INPUT", "Invalid request fields");
  return decoded.data;
}
function pageCursor(value: string | undefined): [number, string] | undefined {
  if (!value) return;
  try {
    return keyset.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  } catch {
    throw new HttpError(400, "INVALID_INPUT", "Invalid cursor");
  }
}
function pageNext(rows: DbRow[], limit: number, field: string) {
  const row = rows[limit - 1];
  return rows.length > limit && row
    ? Buffer.from(JSON.stringify([Number(row[field]), row.id])).toString("base64url")
    : null;
}
function incidentView(row: DbRow) {
  const evidenceSummary = [
    { kind: "log", count: Number(row.log_count) },
    { kind: "probe", count: Number(row.probe_count) },
  ].filter((entry) => entry.count > 0);
  return {
    id: row.id,
    serviceId: row.service_id,
    fixtureEpoch: row.epoch,
    state: row.state,
    version: row.state_version,
    openedAt: time(row.opened_at),
    closedAt: row.closed_at === null ? null : time(row.closed_at),
    latestActivityAt: time(row.latest_activity ?? row.opened_at),
    detectedRevision: row.detected_revision ?? null,
    evidenceSummary,
    scenarioProvenance: "synthetic_demo",
  };
}
function evidenceView(row: DbRow) {
  return {
    id: row.id,
    kind: row.kind,
    observedAt: time(row.observed_at),
    fixtureEpoch: row.epoch,
    revision: row.revision,
    correlationId: row.correlation_id,
    payload: JSON.parse(String(row.payload)),
  };
}
function getIncident(db: Database, value: unknown, summary = false) {
  const incidentId = parse(IncidentId, value);
  const row = db.connection
    .prepare(
      (summary ? incidentProjection : "SELECT * FROM incidents") + " WHERE service_id=? AND id=?",
    )
    .get(DEMO_ID, incidentId);
  if (!row) throw new HttpError(404, "NOT_FOUND", "Incident not found");
  return row;
}
function readMutation<T extends z.ZodType>(req: Request, schema: T) {
  if (!req.is("application/json"))
    throw new HttpError(415, "UNSUPPORTED_TYPE", "JSON body required");
  return { data: parse(schema, req.body), key: parse(id, req.get("idempotency-key")) };
}

export function createGateway(config: Config, db: Database, publish: Publish) {
  return new Gateway(
    db,
    [...fixtureAdapters(), ...loadLiveAdapters(process.env)],
    publish,
    Date.now,
    { deadlineMs: 15000, attemptMs: 6000, cacheMs: config.AI_CACHE_TTL_MS },
  );
}

export function phase4Routes(
  config: Config,
  getDatabase: () => Database | undefined,
  publish: Publish,
  stop: AbortSignal | undefined,
  getWorkflow: () => Workflow | undefined = () => undefined,
) {
  const routes = Router();
  const gatewayByDb = new WeakMap<Database, Gateway>();
  const gatewayFor = (db: Database) => {
    const workflow = getWorkflow();
    if (workflow) return workflow.gateway;
    let gateway = gatewayByDb.get(db);
    if (!gateway) {
      gateway = createGateway(config, db, publish);
      gatewayByDb.set(db, gateway);
    }
    return gateway;
  };
  const store = () => {
    const db = getDatabase();
    if (!db) throw new HttpError(503, "LOCAL_UNAVAILABLE", "Storage is unavailable");
    return db;
  };
  const send = (res: Response, data: unknown) =>
    res.json({ data, requestId: res.locals.requestId });
  const operator = authorize(config.OPERATOR_TOKEN, "operator", config.WEB_ORIGIN);
  const workflow = () => {
    store();
    const current = getWorkflow();
    if (!current) throw new HttpError(503, "LOCAL_UNAVAILABLE", "Recovery workflow is not ready");
    return current;
  };
  const reply = (res: Response, result: ReturnType<Workflow["diagnose"]>) =>
    send(res.status(result.status), result.data);
  let fixtureBusy = false;
  let minuteStart = 0,
    checkCount = 0;
  let logWindow = 0,
    logCount = 0;

  routes.get("/api/v1/monitoring/status", operator, (req, res) => {
    parse(empty, req.query);
    const db = store(),
      probe = latestProbe(db),
      snapshot = db.snapshot();
    const fresh =
      probe &&
      probe.epoch === snapshot.epoch &&
      probe.revision === snapshot.configRevision &&
      Date.now() - Number(probe.observed_at) <
        Math.max(
          config.PROBE_INTERVAL_MS * 2,
          config.PROBE_INTERVAL_MS + config.PROBE_DEADLINE_MS + 250,
        );
    send(res, {
      serviceId: DEMO_ID,
      intervalMs: config.PROBE_INTERVAL_MS,
      deadlineMs: config.PROBE_DEADLINE_MS,
      status: fresh ? "current" : "awaiting_sample",
      latest: fresh ? evidenceView(probe) : null,
      snapshotSeq: snapshotSeq(db),
    });
  });
  routes.get("/api/v1/monitoring/probes", operator, (req, res) => {
    const { limit, cursor: input } = parse(
      z.strictObject({ limit: count(50, 20), cursor }),
      req.query,
    );
    const after = pageCursor(input),
      db = store();
    const rows = db.connection
      .prepare(
        "SELECT * FROM evidence WHERE service_id=? AND kind='probe' AND (observed_at,id)<(?,?) ORDER BY observed_at DESC,id DESC LIMIT ?",
      )
      .all(DEMO_ID, after?.[0] ?? Number.MAX_SAFE_INTEGER, after?.[1] ?? "", limit + 1);
    send(res, {
      items: rows.slice(0, limit).map(evidenceView),
      nextCursor: pageNext(rows, limit, "observed_at"),
      snapshotSeq: snapshotSeq(db),
    });
  });
  routes.get("/api/v1/incidents", operator, (req, res) => {
    const { limit, cursor: input } = parse(
      z.strictObject({ limit: count(50, 20), cursor }),
      req.query,
    );
    const after = pageCursor(input),
      db = store();
    const rows = db.connection
      .prepare(
        incidentProjection +
          " WHERE service_id=? AND (opened_at,id)<(?,?) ORDER BY opened_at DESC,id DESC LIMIT ?",
      )
      .all(DEMO_ID, after?.[0] ?? Number.MAX_SAFE_INTEGER, after?.[1] ?? "", limit + 1);
    send(res, {
      items: rows.slice(0, limit).map(incidentView),
      nextCursor: pageNext(rows, limit, "opened_at"),
      snapshotSeq: snapshotSeq(db),
    });
  });
  routes.get("/api/v1/incidents/:id", operator, (req, res) => {
    parse(empty, req.query);
    const db = store(),
      row = getIncident(db, req.params.id, true);
    send(res, {
      incident: {
        ...incidentView(row),
        targetRevision: db.snapshot().configRevision,
        latestAnalysis: null,
        proposal: null,
        validation: null,
        decision: null,
        recovery: null,
        actionsAllowed: row.state === "DETECTED" ? ["reset"] : [],
        ...getWorkflow()?.detail(String(row.id)),
      },
      snapshotSeq: snapshotSeq(db),
    });
  });
  const prefix = "/api/v1/incidents/";
  const versionBody = z.strictObject({ version: epoch });
  routes.post(prefix + ":id/analyses", operator, parseBody, (req, res) => {
    parse(empty, req.query);
    const incidentId = parse(IncidentId, req.params.id);
    const { data, key } = readMutation(
      req,
      versionBody.extend({ mode: z.enum(["fixture", "live"]) }),
    );
    reply(res, workflow().diagnose(incidentId, data, key, prefix + incidentId + "/analyses"));
  });
  routes.post(prefix + ":id/proposals/:proposalId/validations", operator, parseBody, (req, res) => {
    parse(empty, req.query);
    const incidentId = parse(IncidentId, req.params.id),
      proposalId = parse(id, req.params.proposalId);
    const { data, key } = readMutation(req, versionBody);
    reply(
      res,
      workflow().validate(
        incidentId,
        proposalId,
        data,
        key,
        prefix + incidentId + "/proposals/" + proposalId + "/validations",
      ),
    );
  });
  routes.post(
    prefix + ":id/validations/:validationId/decision",
    operator,
    parseBody,
    (req, res) => {
      parse(empty, req.query);
      const incidentId = parse(IncidentId, req.params.id),
        validationId = parse(id, req.params.validationId);
      const { data, key } = readMutation(
        req,
        versionBody.extend({
          decision: z.enum(["approve", "reject"]),
          proposalId: id,
          manifestDigest: Digest,
          targetRevision: epoch,
        }),
      );
      reply(
        res,
        workflow().decide(
          incidentId,
          validationId,
          data,
          key,
          prefix + incidentId + "/validations/" + validationId + "/decision",
        ),
      );
    },
  );
  routes.post(prefix + ":id/recoveries/:attemptId/reconcile", operator, parseBody, (req, res) => {
    parse(empty, req.query);
    const incidentId = parse(IncidentId, req.params.id),
      attemptId = parse(id, req.params.attemptId);
    const { data, key } = readMutation(req, versionBody);
    reply(
      res,
      workflow().reconcile(
        incidentId,
        attemptId,
        data,
        key,
        prefix + incidentId + "/recoveries/" + attemptId + "/reconcile",
      ),
    );
  });
  routes.get("/api/v1/incidents/:id/evidence", operator, (req, res) => {
    const { limit, after: input } = parse(
      z.strictObject({ limit: count(100, 50), after: cursor }),
      req.query,
    );
    const after = pageCursor(input),
      db = store(),
      row = getIncident(db, req.params.id);
    const rows = db.connection
      .prepare(
        "SELECT * FROM evidence WHERE incident_id=? AND (observed_at,id)>(?,?) ORDER BY observed_at,id LIMIT ?",
      )
      .all(String(row.id), after?.[0] ?? 0, after?.[1] ?? "", limit + 1);
    send(res, {
      items: rows.slice(0, limit).map(evidenceView),
      nextCursor: pageNext(rows, limit, "observed_at"),
    });
  });
  routes.get("/api/v1/incidents/:id/timeline", operator, (req, res) => {
    const { limit, afterSeq } = parse(
      z.strictObject({
        limit: count(100, 50),
        afterSeq: z
          .string()
          .regex(/^\d{1,16}$/)
          .default("0")
          .transform(Number)
          .pipe(epoch),
      }),
      req.query,
    );
    const db = store(),
      row = getIncident(db, req.params.id);
    const rows = db.connection
      .prepare("SELECT * FROM audit_events WHERE incident_id=? AND seq>? ORDER BY seq LIMIT ?")
      .all(String(row.id), afterSeq, limit + 1);
    const items = rows.slice(0, limit).map((record) => {
      const payload = JSON.parse(String(record.payload));
      return {
        seq: record.seq,
        type: record.type,
        occurredAt: time(record.occurred_at),
        actor: record.actor,
        source: record.source,
        operationId: payload.operationId ?? null,
        summary: payload.summary,
      };
    });
    send(res, {
      items,
      nextAfterSeq: rows.length > limit ? items.at(-1)?.seq : null,
      snapshotSeq: snapshotSeq(db),
    });
  });
  for (const method of ["activate", "reset"] as const)
    routes.post("/api/v1/demo/" + method, operator, parseBody, (req, res) => {
      parse(empty, req.query);
      if (fixtureBusy)
        throw new HttpError(409, "OPERATION_BUSY", "Gateway fixture check is running");
      const { data, key } = readMutation(
        req,
        method === "activate" ? SimulationActivation : SimulationReset,
      );
      const db = store();
      const result = simulation(db, data, key);
      result.events.forEach(publish);
      send(res, {
        ...result.data,
        serviceId: DEMO_ID,
        actionsAllowed: method === "activate" ? ["reset"] : ["activate", "reset"],
        status: "unavailable",
      });
    });
  routes.get("/api/v1/providers/health", operator, (req, res) => {
    parse(empty, req.query);
    const db = store();
    const items = gatewayFor(db)
      .health()
      .map((item) => ({
        ...item,
        openUntil: item.openUntil === null ? null : time(item.openUntil),
        rateLimitedUntil: item.rateLimitedUntil === null ? null : time(item.rateLimitedUntil),
      }));
    send(res, { items, snapshotSeq: snapshotSeq(db) });
  });
  routes.get("/api/v1/providers/usage", operator, (req, res) => {
    const { limit } = parse(z.strictObject({ limit: count(100, 20) }), req.query);
    const db = store();
    const items = gatewayFor(db)
      .usage(limit)
      .map((item) => ({
        ...item,
        startedAt: time(item.startedAt),
      }));
    send(res, { items, snapshotSeq: snapshotSeq(db) });
  });
  routes.post(PATH, operator, parseBody, async (req, res) => {
    parse(empty, req.query);
    const { data, key } = readMutation(req, fixtureCheck);
    const db = store();
    const { receipt, fingerprint } = readReceipt(db, PATH, key, data);
    if (receipt) {
      send(res, receipt);
      return;
    }
    if (fixtureBusy) throw new HttpError(409, "OPERATION_BUSY", "Gateway fixture check is running");
    const snapshot = db.snapshot();
    if (snapshot.epoch !== data.epoch)
      throw new HttpError(409, "STALE_TARGET", "Fixture epoch is stale");
    const now = Date.now();
    if (now - minuteStart >= 60_000) {
      minuteStart = now;
      checkCount = 0;
    }
    if (checkCount++ >= 24)
      throw new HttpError(429, "LOCAL_LIMIT", "Fixture check intake limit reached");
    const disconnect = new AbortController();
    const close = () => disconnect.abort();
    res.once("close", close);
    fixtureBusy = true;
    try {
      const signal = stop ? AbortSignal.any([disconnect.signal, stop]) : disconnect.signal;
      const result = await gatewayFor(db).run(
        {
          mode: "fixture",
          correlationId: res.locals.requestId,
          schemaVersion: 1,
          promptVersion: 1,
          configRevision: snapshot.configRevision,
          epoch: snapshot.epoch,
          evidence: [{ id: DEMO_ID, code: "OK", outcome: "healthy" }],
        },
        data.script,
        signal,
      );
      saveReceipt(db, PATH, key, fingerprint, result, Date.now());
      if (!disconnect.signal.aborted) send(res, result);
    } finally {
      fixtureBusy = false;
      res.off("close", close);
    }
  });

  routes.post(
    "/internal/v1/logs",
    authorize(config.DEMO_TOKEN, "internal", config.WEB_ORIGIN),
    parseBody,
    (req, res) => {
      parse(empty, req.query);
      if (!req.is("application/json"))
        throw new HttpError(415, "UNSUPPORTED_TYPE", "JSON body required");
      const log = parse(StructuredLog.extend({ code: ProbeCode }), req.body);
      const at = Date.now();
      if (at - logWindow >= 60_000) {
        logWindow = at;
        logCount = 0;
      }
      if (logCount++ >= 150)
        throw new HttpError(429, "LOCAL_LIMIT", "Demo log intake limit reached");
      ingestLog(
        store(),
        log,
        [config.OPERATOR_TOKEN, config.DEMO_TOKEN, ...config.providerSecrets],
        at,
      ).forEach(publish);
      res.status(204).end();
    },
  );
  return routes;
}

export function actionsAllowed(db: Database) {
  const current = db.snapshot(),
    incident = activeIncident(db);
  if (incident && !resettable.has(IncidentState.parse(incident.state))) return [];
  return current.scenario === "healthy" && !incident ? ["activate", "reset"] : ["reset"];
}
