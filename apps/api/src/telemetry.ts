import { randomUUID } from "node:crypto";
import { DEMO_ID, ProbeSample, StructuredLog, z } from "@devrescue/contracts";
import type { RuntimeSnapshot } from "@devrescue/contracts";
import type { Database } from "./db/database.js";
import { audit } from "./events.js";
import type { Change } from "./events.js";
import { HttpError, redact } from "./security.js";

const HOUR = 3_600_000;
const EVIDENCE_BYTES = 50 * 1024 * 1024;
const MAX_UNLINKED = 2500;

export function activeIncident(db: Database) {
  return db.connection
    .prepare("SELECT * FROM incidents WHERE service_id=? AND closed_at IS NULL")
    .get(DEMO_ID);
}

export function latestProbe(db: Database) {
  return db.connection
    .prepare(
      "SELECT * FROM evidence WHERE service_id=? AND kind='probe' ORDER BY observed_at DESC,rowid DESC LIMIT 1",
    )
    .get(DEMO_ID);
}

function trimUnlinked(db: Database, at: number) {
  db.connection
    .prepare("DELETE FROM evidence WHERE service_id=? AND incident_id IS NULL AND observed_at<?")
    .run(DEMO_ID, at - 24 * HOUR);
  db.connection
    .prepare(
      "DELETE FROM evidence WHERE id IN (SELECT id FROM evidence WHERE service_id=? AND incident_id IS NULL ORDER BY observed_at DESC,id DESC LIMIT -1 OFFSET ?)",
    )
    .run(DEMO_ID, MAX_UNLINKED - 1);
}

export function pruneClosedIncidents(db: Database, now: number) {
  db.connection
    .prepare("DELETE FROM incidents WHERE closed_at IS NOT NULL AND closed_at < ?")
    .run(now - 7 * 24 * HOUR);
}

function insertEvidence(
  db: Database,
  row: {
    id: string;
    incidentId: string | null;
    kind: "probe" | "log";
    epoch: number;
    revision: number;
    at: number;
    correlationId: string;
    payload: unknown;
  },
) {
  const json = JSON.stringify(row.payload);
  const bytes = Buffer.byteLength(json);
  trimUnlinked(db, row.at);
  let size = Number(
    db.connection.prepare("SELECT coalesce(sum(byte_count),0) AS n FROM evidence").get()?.n ?? 0,
  );
  if (size + bytes > EVIDENCE_BYTES) {
    db.connection
      .prepare(
        "DELETE FROM evidence WHERE id IN (SELECT id FROM evidence WHERE service_id=? AND incident_id IS NULL ORDER BY observed_at,id LIMIT 100)",
      )
      .run(DEMO_ID);
    pruneClosedIncidents(db, row.at);
    size = Number(
      db.connection.prepare("SELECT coalesce(sum(byte_count),0) AS n FROM evidence").get()?.n ?? 0,
    );
  }
  if (bytes > 16384 || size + bytes > EVIDENCE_BYTES)
    throw new HttpError(429, "LOCAL_LIMIT", "Protected evidence reached its storage limit");
  db.connection
    .prepare(
      "INSERT INTO evidence (id,service_id,incident_id,kind,epoch,revision,observed_at,correlation_id,payload,byte_count) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    .run(
      row.id,
      DEMO_ID,
      row.incidentId,
      row.kind,
      row.epoch,
      row.revision,
      row.at,
      row.correlationId,
      json,
      bytes,
    );
}

export function recordSample(
  db: Database,
  snapshot: RuntimeSnapshot,
  sample: ProbeSample,
  correlationId: string,
  maxGap: number,
  at = Date.now(),
): Change[] | undefined {
  return db.transaction(() => {
    const current = db.snapshot();
    if (snapshot.epoch !== current.epoch || snapshot.configRevision !== current.configRevision)
      return undefined;
    const events: Change[] = [];
    const prior = latestProbe(db);
    const priorSample = prior
      ? ProbeSample.safeParse(JSON.parse(String(prior.payload)))
      : undefined;
    const previous = priorSample?.success ? priorSample.data : undefined;
    const same =
      prior &&
      prior.epoch === snapshot.epoch &&
      prior.revision === snapshot.configRevision &&
      previous &&
      sample.startedAt >= previous.startedAt &&
      sample.startedAt - previous.startedAt <= maxGap;
    sample = {
      ...sample,
      failures: sample.outcome === "target_failure" ? (same ? previous.failures : 0) + 1 : 0,
      successes: sample.outcome === "healthy" ? (same ? previous.successes : 0) + 1 : 0,
    };
    let active = activeIncident(db);
    let opened = false;
    if (!active && sample.failures >= 3) {
      pruneClosedIncidents(db, at);
      const count = Number(db.connection.prepare("SELECT count(*) AS n FROM incidents").get()?.n);
      if (count < 100) {
        const id = randomUUID();
        db.connection
          .prepare(
            "INSERT INTO incidents (id,service_id,epoch,state,state_version,opened_at) VALUES (?,?,?,'DETECTED',0,?)",
          )
          .run(id, DEMO_ID, snapshot.epoch, at);
        active = activeIncident(db);
        opened = true;
      } else if (sample.failures === 3) {
        events.push(
          audit(db, "monitoring.incident_limit", {
            at,
            topic: "monitoring.changed",
            source: "monitor",
            summary: "Incident admission paused at the retention cap",
          }),
        );
      }
    }
    const incidentId = active?.epoch === snapshot.epoch ? String(active.id) : null;
    insertEvidence(db, {
      id: randomUUID(),
      incidentId,
      kind: "probe",
      epoch: snapshot.epoch,
      revision: snapshot.configRevision,
      at,
      correlationId,
      payload: sample,
    });
    if (incidentId) {
      const correlations = opened
        ? db.connection
            .prepare(
              "SELECT correlation_id FROM evidence WHERE service_id=? AND kind='probe' AND epoch=? AND revision=? ORDER BY observed_at DESC,rowid DESC LIMIT 3",
            )
            .all(DEMO_ID, snapshot.epoch, snapshot.configRevision)
            .map((row) => String(row.correlation_id))
        : [correlationId];
      for (const correlation of correlations)
        db.connection
          .prepare(
            "UPDATE evidence SET incident_id=? WHERE service_id=? AND incident_id IS NULL AND epoch=? AND revision=? AND correlation_id=?",
          )
          .run(incidentId, DEMO_ID, snapshot.epoch, snapshot.configRevision, correlation);
      events.push(
        audit(db, opened ? "incident.detected" : "incident.evidence", {
          at,
          incidentId,
          topic: "incident.changed",
          source: "synthetic_demo",
          summary: opened
            ? "Incident opened after three qualifying probe samples"
            : "Probe evidence recorded",
          details: {
            epoch: snapshot.epoch,
            revision: snapshot.configRevision,
            outcome: sample.outcome,
          },
        }),
      );
    }
    if (!same || previous?.outcome !== sample.outcome)
      events.push(
        audit(db, "monitoring.status", {
          at,
          topic: "monitoring.changed",
          source: "monitor",
          summary: "Persisted monitoring status changed",
          details: { outcome: sample.outcome },
        }),
      );
    return events;
  });
}

export function ingestLog(
  db: Database,
  log: z.infer<typeof StructuredLog>,
  secrets: readonly string[],
  now = Date.now(),
): Change[] {
  const time = Date.parse(log.observedAt);
  if (Math.abs(now - time) > 60_000)
    throw new HttpError(400, "INVALID_INPUT", "Log timestamp outside the intake window");
  const payload = { severity: log.severity, code: log.code, message: redact(log.message, secrets) };
  return db.transaction(() => {
    const old = db.connection.prepare("SELECT * FROM evidence WHERE id=?").get(log.id);
    if (old) {
      if (
        old.kind === "log" &&
        old.epoch === log.epoch &&
        old.revision === log.revision &&
        old.observed_at === time &&
        old.correlation_id === log.correlationId &&
        old.payload === JSON.stringify(payload)
      )
        return [];
      throw new HttpError(409, "IDEMPOTENCY_CONFLICT", "Evidence identifier already exists");
    }
    const current = db.snapshot();
    if (current.epoch !== log.epoch || current.configRevision !== log.revision)
      throw new HttpError(409, "STALE_TARGET", "Log configuration revision is stale");
    const attached = db.connection
      .prepare(
        "SELECT incident_id FROM evidence WHERE service_id=? AND epoch=? AND revision=? AND kind='probe' AND correlation_id=? AND incident_id IS NOT NULL LIMIT 1",
      )
      .get(DEMO_ID, log.epoch, log.revision, log.correlationId);
    const incidentId = attached ? String(attached.incident_id) : null;
    insertEvidence(db, {
      id: log.id,
      incidentId,
      kind: "log",
      epoch: log.epoch,
      revision: log.revision,
      at: time,
      correlationId: log.correlationId,
      payload,
    });
    return incidentId
      ? [
          audit(db, "incident.evidence", {
            at: now,
            incidentId,
            topic: "incident.changed",
            source: "synthetic_demo",
            summary: "Correlated demo log recorded",
          }),
        ]
      : [];
  });
}
