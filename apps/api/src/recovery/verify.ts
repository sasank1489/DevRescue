import { DEMO_ID, ProbeSample, RecoveryConfig } from "@devrescue/contracts";
import type { Database } from "../db/database.js";
import type { Change, Publish } from "../events.js";
import { HttpError } from "../security.js";
import { advance, candidate, incident, matches } from "./domain.js";
import type { Candidate, Case } from "./domain.js";

const horizon = 20_000;
const uncertain = "RECONCILIATION_REQUIRED";
type Window = {
  ids: string[];
  streak: number;
  failures: number;
  lastAt: number;
  startedAt: number;
};

export class Recovery {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private deadline: number | undefined;
  constructor(
    private readonly db: Database,
    private readonly publish: Publish,
    private readonly now = Date.now,
    private readonly elapsed = () => performance.now(),
    private readonly windowMs = horizon,
  ) {}

  close() {
    clearTimeout(this.timer);
    this.deadline = undefined;
  }

  apply(
    incidentId: string,
    attemptId: string,
    guard: (current: Case, item: Candidate, validationId: string) => void,
  ) {
    let changes: Change[];
    try {
      changes = this.db.transaction(() => {
        const current = incident(this.db, incidentId);
        if (current.state !== "APPROVED" || current.recovery !== attemptId) return [];
        const execution = this.row(current, attemptId);
        const item = candidate(this.db, current, String(execution.proposal_id));
        const at = this.now();
        try {
          guard(current, item, String(execution.validation_id));
          const runtime = this.db.snapshot();
          if (!matches(runtime, item, item.revision, item.before)) throw new Error("stale apply");
        } catch {
          this.step(attemptId, "VALIDATION_FAILED", at, { reason: "apply_preflight_refused" });
          return [
            advance(
              this.db,
              current,
              "VALIDATION_FAILED",
              "recovery.preflight_failed",
              "Recovery preflight refused the write",
              at,
              attemptId,
            ),
          ];
        }
        const applying = advance(
          this.db,
          current,
          "APPLYING",
          "recovery.applying",
          "Approved synthetic recovery claimed",
          at,
          attemptId,
        );
        this.db.connection
          .prepare(
            "UPDATE recovery_attempts SET step='APPLYING',prior_config=?,prior_revision=?,updated_at=? WHERE id=? AND step='APPROVED'",
          )
          .run(JSON.stringify(item.before), item.revision, at, attemptId);
        this.writeConfig(item, item.revision, item.after, at);
        this.db.connection
          .prepare("UPDATE recovery_attempts SET applied_revision=?,applied_at=? WHERE id=?")
          .run(item.revision + 1, at, attemptId);
        this.openWindow(attemptId, "VERIFYING_LIVE", at);
        return [
          applying,
          advance(
            this.db,
            incident(this.db, incidentId),
            "VERIFYING_LIVE",
            "recovery.verifying",
            "Candidate applied atomically; verifying live probes",
            at,
            attemptId,
          ),
        ];
      });
    } catch {
      this.fence(incidentId, attemptId, "apply_result_uncertain");
      return;
    }
    changes.forEach(this.publish);
    if (changes.at(-1)?.state === "VERIFYING_LIVE") this.arm(incidentId, attemptId);
  }

  // Called only after the corresponding monitor sample is committed.
  observe(correlationId: string) {
    const open = this.db.connection
      .prepare(
        "SELECT id,active_recovery_id FROM incidents WHERE service_id=? AND state IN ('VERIFYING_LIVE','VERIFYING_ROLLBACK')",
      )
      .get(DEMO_ID);
    if (!open || typeof open.active_recovery_id !== "string") return;
    const id = String(open.id),
      attemptId = open.active_recovery_id;
    if (this.deadline === undefined) return;
    if (this.elapsed() >= this.deadline) {
      this.expire(id, attemptId);
      return;
    }
    try {
      const committed = this.db.transaction(() => {
        const current = incident(this.db, id);
        const row = this.row(current, attemptId);
        const item = candidate(this.db, current, String(row.proposal_id));
        const rollback = current.state === "VERIFYING_ROLLBACK";
        const restored = rollback ? this.rollbackRow(attemptId) : undefined;
        const revision = Number(rollback ? restored?.restored_revision : row.applied_revision);
        if (!matches(this.db.snapshot(), item, revision, rollback ? item.before : item.after))
          return this.quarantine(current, attemptId, "verification_target_uncertain", this.now());
        const sample = this.db.connection
          .prepare(
            "SELECT id,payload,observed_at FROM evidence WHERE incident_id=? AND kind='probe' AND correlation_id=? AND revision=? AND epoch=? LIMIT 1",
          )
          .get(id, correlationId, revision, item.epoch);
        if (!sample) return;
        const payload = ProbeSample.parse(JSON.parse(String(sample.payload)));
        const window = this.window(row.result);
        const observed = Number(sample.observed_at);
        if (
          payload.startedAt <= window.startedAt ||
          observed > Number(row.verification_deadline) ||
          observed <= window.lastAt ||
          window.ids.includes(String(sample.id))
        )
          return;
        const good =
          payload.legs.length === 3 &&
          new Set(payload.legs.map((leg) => leg.leg)).size === 3 &&
          payload.legs.every(
            (leg) =>
              leg.outcome === "healthy" && leg.code === "OK" && leg.observedRevision === revision,
          );
        // A missed cadence never extends a previously observed streak.
        const consecutive = window.lastAt === 0 || observed - window.lastAt <= this.maxGap;
        const next = {
          ...window,
          ids: [...window.ids.slice(-19), String(sample.id)],
          lastAt: observed,
          streak: good ? (consecutive ? window.streak : 0) + 1 : 0,
          failures: window.failures + (good ? 0 : 1),
        };
        const at = this.now();
        this.step(attemptId, current.state, at, next);
        if (next.streak < 3) return;
        if (rollback) {
          this.db.connection
            .prepare(
              "UPDATE rollbacks SET health_outcome='healthy',updated_at=? WHERE recovery_id=?",
            )
            .run(at, attemptId);
          this.step(attemptId, "ROLLBACK_COMPLETE", at, { ...next, health: "healthy" });
          return advance(
            this.db,
            current,
            "ROLLBACK_COMPLETE",
            "rollback.verified",
            "Restored configuration and live health were verified",
            at,
            attemptId,
          );
        }
        this.step(attemptId, "RECOVERED", at, {
          ...next,
          health: "healthy",
          durationMs: Math.max(0, at - Number(row.applied_at)),
        });
        return advance(
          this.db,
          current,
          "RECOVERED",
          "recovery.verified",
          "Three fresh live samples verified recovery",
          at,
          attemptId,
        );
      });
      if (committed) {
        this.close();
        this.publish(committed);
      }
    } catch {
      this.fence(id, attemptId, "verification_result_uncertain");
    }
  }

  maxGap = 5_000;

  expire(id: string, attemptId: string) {
    this.close();
    const events: Change[] = [];
    try {
      this.db.transaction(() => {
        const current = incident(this.db, id);
        if (current.recovery !== attemptId) return;
        const row = this.row(current, attemptId);
        const at = this.now();
        if (current.state === "VERIFYING_LIVE") {
          const item = candidate(this.db, current, String(row.proposal_id));
          events.push(...this.restore(current, item, attemptId, at, "live_verification_deadline"));
        } else if (current.state === "VERIFYING_ROLLBACK") {
          const item = candidate(this.db, current, String(row.proposal_id));
          const restored = this.rollbackRow(attemptId);
          if (
            !restored ||
            !matches(this.db.snapshot(), item, Number(restored.restored_revision), item.before)
          ) {
            events.push(this.quarantine(current, attemptId, "rollback_revision_uncertain", at));
            return;
          }
          const window = this.window(row.result);
          const health = window.failures ? "unhealthy" : "unverified";
          this.db.connection
            .prepare("UPDATE rollbacks SET health_outcome=?,updated_at=? WHERE recovery_id=?")
            .run(health, at, attemptId);
          this.step(attemptId, "ROLLBACK_COMPLETE", at, { ...window, health });
          events.push(
            advance(
              this.db,
              current,
              "ROLLBACK_COMPLETE",
              "rollback.completed",
              "Prior configuration is known; live health was not established",
              at,
              attemptId,
              { health },
            ),
          );
        }
      });
    } catch {
      this.fence(id, attemptId, "rollback_write_failed");
      return;
    }
    events.forEach(this.publish);
    if (events.at(-1)?.state === "VERIFYING_ROLLBACK") this.arm(id, attemptId);
  }

  reconcile(current: Case, attemptId: string, at: number): Change[] {
    if (current.state !== uncertain || current.recovery !== attemptId)
      throw new HttpError(409, "INVALID_TRANSITION", "Recovery is not awaiting reconciliation");
    const row = this.row(current, attemptId);
    const item = candidate(this.db, current, String(row.proposal_id));
    const runtime = this.db.snapshot();
    const prior =
      row.prior_config === null
        ? item.before
        : RecoveryConfig.parse(JSON.parse(String(row.prior_config)));
    if (!this.samePrior(item, prior, row.prior_revision))
      throw new HttpError(409, "RECONCILIATION_REQUIRED", "Prior configuration is uncertain");
    const restored = this.rollbackRow(attemptId);
    if (
      row.applied_revision !== null &&
      matches(runtime, item, Number(row.applied_revision), item.after)
    )
      return this.restore(current, item, attemptId, at, "operator_reconciliation");
    const knownRestored =
      restored &&
      restored.config_outcome === "restored" &&
      matches(runtime, item, Number(restored.restored_revision), prior);
    if (!knownRestored && !matches(runtime, item, item.revision, prior))
      throw new HttpError(409, "RECONCILIATION_REQUIRED", "Current target revision is uncertain");
    this.saveRollback(
      attemptId,
      row.applied_revision === null ? null : Number(row.applied_revision),
      runtime.configRevision,
      knownRestored ? "restored" : "prior_already_current",
      at,
      "operator_reconciliation",
    );
    this.openWindow(attemptId, "VERIFYING_ROLLBACK", at);
    return [
      advance(
        this.db,
        current,
        "VERIFYING_ROLLBACK",
        "rollback.reconciled",
        "Known configuration confirmed; verifying fresh live health",
        at,
        attemptId,
        undefined,
        "operator",
      ),
    ];
  }

  arm(id: string, attemptId: string) {
    this.close();
    this.deadline = this.elapsed() + this.windowMs;
    this.timer = setTimeout(() => this.expire(id, attemptId), this.windowMs);
    this.timer.unref();
  }

  private restore(current: Case, item: Candidate, attemptId: string, at: number, reason: string) {
    const row = this.row(current, attemptId);
    const expected = Number(row.applied_revision);
    const prior = RecoveryConfig.safeParse(JSON.parse(String(row.prior_config)));
    if (
      !prior.success ||
      !this.samePrior(item, prior.data, row.prior_revision) ||
      row.applied_revision === null ||
      !matches(this.db.snapshot(), item, expected, item.after)
    )
      return [this.quarantine(current, attemptId, "rollback_target_uncertain", at)];
    const live = this.window(row.result);
    const rolling = advance(
      this.db,
      current,
      "ROLLING_BACK",
      "rollback.restoring",
      "Restoring the saved configuration at the applied revision",
      at,
      attemptId,
      { reason, liveEvidenceIds: live.ids, liveFailureCount: live.failures },
    );
    this.step(attemptId, "ROLLING_BACK", at, {
      reason,
      liveVerification: JSON.parse(String(row.result)),
    });
    this.writeConfig(item, expected, prior.data, at);
    this.saveRollback(attemptId, expected, expected + 1, "restored", at, reason);
    this.openWindow(attemptId, "VERIFYING_ROLLBACK", at);
    return [
      rolling,
      advance(
        this.db,
        incident(this.db, current.id),
        "VERIFYING_ROLLBACK",
        "rollback.verifying",
        "Prior configuration restored at a forward revision",
        at,
        attemptId,
      ),
    ];
  }

  private writeConfig(item: Candidate, revision: number, config: RecoveryConfig, at: number) {
    const update = this.db.connection
      .prepare(
        "UPDATE demo_service SET request_timeout_ms=?,readiness_mode=?,config_revision=config_revision+1,updated_at=? WHERE id=? AND fixture_epoch=? AND config_revision=? AND scenario=?",
      )
      .run(
        config.requestTimeoutMs,
        config.readinessMode,
        at,
        DEMO_ID,
        item.epoch,
        revision,
        item.scenario,
      );
    if (update.changes !== 1) throw new Error("Configuration compare-and-set failed");
  }
  private samePrior(item: Candidate, prior: RecoveryConfig, revision: unknown) {
    return (
      (revision === null || revision === item.revision) &&
      prior.requestTimeoutMs === item.before.requestTimeoutMs &&
      prior.readinessMode === item.before.readinessMode
    );
  }
  private row(current: Case, id: string) {
    const row = this.db.connection
      .prepare(
        "SELECT r.*,d.validation_id,d.decision FROM recovery_attempts r JOIN decisions d ON d.id=r.decision_id JOIN validations v ON v.id=d.validation_id JOIN proposals p ON p.id=r.proposal_id JOIN analyses a ON a.id=p.analysis_id WHERE r.id=? AND a.incident_id=? AND v.proposal_id=p.id AND d.decision='approve'",
      )
      .get(id, current.id);
    if (!row || current.recovery !== id)
      throw new HttpError(404, "NOT_FOUND", "Recovery attempt not found");
    return row;
  }
  private rollbackRow(id: string) {
    return this.db.connection.prepare("SELECT * FROM rollbacks WHERE recovery_id=?").get(id);
  }
  private saveRollback(
    id: string,
    candidate: number | null,
    restored: number | null,
    config: string,
    at: number,
    reason: string,
  ) {
    this.db.connection
      .prepare(
        "INSERT INTO rollbacks (recovery_id,expected_candidate_revision,restored_revision,config_outcome,health_outcome,created_at,updated_at,reason) VALUES (?,?,?,?,'unverified',?,?,?) ON CONFLICT(recovery_id) DO UPDATE SET restored_revision=excluded.restored_revision,config_outcome=excluded.config_outcome,health_outcome='unverified',updated_at=excluded.updated_at,reason=excluded.reason",
      )
      .run(id, candidate, restored, config, at, at, reason);
  }
  private openWindow(id: string, step: string, at: number) {
    this.db.connection
      .prepare("UPDATE recovery_attempts SET verification_deadline=? WHERE id=?")
      .run(at + this.windowMs, id);
    this.step(id, step, at, { startedAt: at, lastAt: 0, streak: 0, failures: 0, ids: [] });
  }
  private window(json: unknown): Window {
    return JSON.parse(String(json)) as Window;
  }
  private step(id: string, step: string, at: number, result: unknown) {
    this.db.connection
      .prepare("UPDATE recovery_attempts SET step=?,updated_at=?,result=? WHERE id=?")
      .run(step, at, JSON.stringify(result), id);
  }
  private quarantine(current: Case, id: string, reason: string, at: number) {
    const row = this.row(current, id);
    if (
      !this.rollbackRow(id) &&
      (current.state === "ROLLING_BACK" ||
        current.state === "VERIFYING_ROLLBACK" ||
        reason.startsWith("rollback"))
    ) {
      const applied = row.applied_revision === null ? null : Number(row.applied_revision);
      const item = candidate(this.db, current, String(row.proposal_id));
      const knownFailure =
        reason === "rollback_write_failed" &&
        applied !== null &&
        matches(this.db.snapshot(), item, applied, item.after);
      this.saveRollback(id, applied, null, knownFailure ? "write_failed" : "unknown", at, reason);
    }
    this.step(id, uncertain, at, {
      ...JSON.parse(String(row.result)),
      reason,
      interruptedStep: current.state,
    });
    return advance(
      this.db,
      current,
      uncertain,
      "recovery.interrupted",
      "Recovery requires guarded reconciliation",
      at,
      id,
      { reason, previousStep: current.state },
    );
  }
  fence(incidentId: string, attemptId: string, reason: string) {
    this.close();
    const event = this.db.transaction(() => {
      const current = incident(this.db, incidentId);
      if (current.recovery !== attemptId || current.state === uncertain) return;
      return this.quarantine(current, attemptId, reason, this.now());
    });
    if (event) this.publish(event);
  }
}
