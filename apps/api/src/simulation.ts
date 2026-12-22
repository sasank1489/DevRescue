import { createHash } from "node:crypto";
import { DEMO_ID, FixtureScenario, Revision, z } from "@devrescue/contracts";
import type { Database } from "./db/database.js";
import { audit } from "./events.js";
import type { Change } from "./events.js";
import { HttpError } from "./security.js";
import { activeIncident } from "./telemetry.js";
import { resettable } from "./recovery/domain.js";
import { IncidentState } from "@devrescue/contracts";

export const SimulationActivation = z.strictObject({ scenario: FixtureScenario, epoch: Revision });
export const SimulationReset = z.strictObject({ epoch: Revision });
export type Mutation = { epoch: number; scenario?: z.infer<typeof FixtureScenario> };

export function readReceipt(db: Database, path: string, key: string, payload: unknown) {
  const fingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const row = db.connection
    .prepare(
      "SELECT path,fingerprint,receipt FROM idempotency_keys WHERE actor='local_operator' AND key=?",
    )
    .get(key);
  if (row && (row.path !== path || row.fingerprint !== fingerprint))
    throw new HttpError(409, "IDEMPOTENCY_CONFLICT", "Key belongs to a different request");
  return { fingerprint, receipt: row ? JSON.parse(String(row.receipt)) : undefined };
}

export function saveReceipt(
  db: Database,
  path: string,
  key: string,
  fingerprint: string,
  receipt: unknown,
  at: number,
  status = 200,
) {
  db.connection
    .prepare(
      "DELETE FROM idempotency_keys WHERE created_at<? AND path IN ('/api/v1/demo/activate','/api/v1/demo/reset','/api/v1/ai/fixture-check')",
    )
    .run(at - 86_400_000);
  db.connection
    .prepare(
      "DELETE FROM idempotency_keys WHERE created_at<? AND path LIKE '/api/v1/incidents/%' AND NOT EXISTS (SELECT 1 FROM incidents WHERE id=json_extract(idempotency_keys.receipt,'$.data.incidentId') AND closed_at IS NULL)",
    )
    .run(at - 86_400_000);
  db.connection
    .prepare(
      "INSERT INTO idempotency_keys (actor,key,method,path,fingerprint,result_status,receipt,created_at) VALUES ('local_operator',?,'POST',?,?,?,?,?)",
    )
    .run(key, path, fingerprint, status, JSON.stringify(receipt), at);
}

export function simulation(db: Database, mutation: Mutation, key: string) {
  const path = mutation.scenario ? "/api/v1/demo/activate" : "/api/v1/demo/reset";
  return db.transaction(() => {
    const { receipt, fingerprint } = readReceipt(db, path, key, mutation);
    if (receipt)
      return { data: receipt as ReturnType<Database["snapshot"]>, events: [] as Change[] };
    const current = db.snapshot();
    if (current.epoch !== mutation.epoch)
      throw new HttpError(409, "STALE_TARGET", "Fixture epoch is stale");
    const active = activeIncident(db);
    const unsettledValidation = db.connection
      .prepare(
        "SELECT id FROM validations WHERE status IN ('queued','running') OR cleanup_status<>'clean' LIMIT 1",
      )
      .get();
    if (unsettledValidation)
      throw new HttpError(409, "RECONCILIATION_REQUIRED", "Validation or cleanup is still pending");
    if (mutation.scenario && (current.scenario !== "healthy" || active))
      throw new HttpError(409, "INVALID_TRANSITION", "Reset the active fixture first");
    if (active && !resettable.has(IncidentState.parse(active.state)))
      throw new HttpError(
        409,
        "RECONCILIATION_REQUIRED",
        "Incident has an active or unresolved workflow",
      );
    const at = Date.now();
    const events: Change[] = [];
    if (active) {
      const incidentId = String(active.id);
      db.connection
        .prepare(
          "UPDATE incidents SET state='CLOSED_BY_RESET',closed_at=?,state_version=state_version+1 WHERE id=?",
        )
        .run(at, incidentId);
      events.push(
        audit(db, "incident.closed_by_reset", {
          at,
          incidentId,
          topic: "incident.changed",
          source: "synthetic_demo",
          summary: "Operator closed the fixture incident by resetting the demo",
        }),
      );
    }
    const scenario = mutation.scenario ?? "healthy";
    db.connection
      .prepare(
        "UPDATE demo_service SET scenario=?, fixture_epoch=fixture_epoch+1,config_revision=config_revision+1,request_timeout_ms=?,readiness_mode=?,updated_at=? WHERE id=?",
      )
      .run(
        scenario,
        scenario === "SCN-01" || scenario === "SCN-03" ? 100 : 750,
        scenario === "SCN-02" ? "misconfigured" : "accepting",
        at,
        DEMO_ID,
      );
    const data = db.snapshot();
    events.push(
      audit(db, mutation.scenario ? "fixture.activated" : "fixture.reset", {
        at,
        topic: "monitoring.changed",
        source: "synthetic_demo",
        summary: mutation.scenario ? "Synthetic fault activated" : "Synthetic demo reset",
        details: { scenario, epoch: data.epoch, revision: data.configRevision },
      }),
    );
    saveReceipt(db, path, key, fingerprint, data, at);
    return { data, events };
  });
}
