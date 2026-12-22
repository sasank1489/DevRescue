import type { Database } from "./db/database.js";
import type { IncidentState } from "@devrescue/contracts";

export type Change = {
  topic: "incident.changed" | "monitoring.changed" | "provider.changed";
  seq: number;
  incidentId: string | null;
  changedAt: string;
  state?: IncidentState;
  version?: number;
  kind?: string;
};

export type Publish = (change: Change) => void;

export function audit(
  db: Database,
  type: string,
  options: {
    topic: Change["topic"];
    at: number;
    incidentId?: string;
    source: string;
    actor?: "local_operator";
    summary: string;
    operationId?: string;
    details?: Record<string, unknown>;
  },
): Change {
  const result = db.connection
    .prepare(
      "INSERT INTO audit_events (incident_id,type,actor,source,payload,occurred_at) VALUES (?,?,?,?,?,?)",
    )
    .run(
      options.incidentId ?? null,
      type,
      options.actor ?? "devrescue",
      options.source,
      JSON.stringify({
        summary: options.summary,
        operationId: options.operationId ?? null,
        ...options.details,
      }),
      options.at,
    );
  return {
    topic: options.topic,
    seq: Number(result.lastInsertRowid),
    incidentId: options.incidentId ?? null,
    changedAt: new Date(options.at).toISOString(),
    kind: type,
  };
}

export function snapshotSeq(db: Database): number {
  return Number(
    db.connection.prepare("SELECT seq FROM sqlite_sequence WHERE name='audit_events'").get()?.seq ??
      0,
  );
}
