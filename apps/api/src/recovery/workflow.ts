import { randomUUID } from "node:crypto";
import { DiagnosisOutput, LocalImage } from "@devrescue/contracts";
import type { Gateway } from "../ai/gateway.js";
import type { Database } from "../db/database.js";
import { audit } from "../events.js";
import type { Change, Publish } from "../events.js";
import { HttpError } from "../security.js";
import { readReceipt, saveReceipt } from "../simulation.js";
import {
  advance,
  candidate,
  candidateDigest,
  checkResult,
  currentCandidate,
  diagnosingFrom,
  incident,
  interruptedRecoveryStates,
  manifest,
  requireVersion,
  sameConfig,
  snapshotEvidence,
  validateDiagnosis,
} from "./domain.js";
import type { Candidate, Case } from "./domain.js";
import { digest } from "./sandbox.js";
import type { Sandbox, SandboxResult } from "./sandbox.js";
import { Recovery } from "./verify.js";

type Reply = {
  status: 200 | 202;
  data: {
    operationId: string;
    incidentId: string;
    state: Case["state"];
    version: number;
    decisionId?: string;
  };
};
type Operation = { reply: Reply; events: Change[]; execute?: () => Promise<void> | void };
type Decision = {
  decision: "approve" | "reject";
  version: number;
  proposalId: string;
  manifestDigest: string;
  targetRevision: number;
};
type WorkOptions = {
  allowLive?: boolean;
  secrets?: string[];
  now?: () => number;
  elapsed?: () => number;
  verificationMs?: number;
  maxProbeGap?: number;
};

export class Workflow {
  private readonly jobs = new Set<Promise<void>>();
  private readonly stop = new AbortController();
  private readonly recovery: Recovery;
  private readonly now: () => number;
  constructor(
    private readonly db: Database,
    readonly gateway: Gateway,
    private readonly sandbox: Sandbox,
    private readonly publish: Publish,
    private readonly options: WorkOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.recovery = new Recovery(db, publish, this.now, options.elapsed, options.verificationMs);
    this.recovery.maxGap = options.maxProbeGap ?? 5000;
  }
  async close() {
    this.stop.abort();
    this.recovery.close();
    await this.idle();
  }
  async idle() {
    await Promise.all(this.jobs);
  }
  observe(correlation: string) {
    if (!this.stop.signal.aborted) this.recovery.observe(correlation);
  }

  // Bootstrap uses durable job IDs only. An interrupted apply is never replayed.
  async startup() {
    const jobs = this.db.connection
      .prepare(
        "SELECT v.id,v.status,v.cleanup_status,a.incident_id FROM validations v JOIN proposals p ON p.id=v.proposal_id JOIN analyses a ON a.id=p.analysis_id WHERE v.status IN ('queued','running') OR v.cleanup_status<>'clean'",
      )
      .all();
    const at = this.now();
    for (const job of jobs) {
      let clean = false;
      if (this.sandbox.image) {
        try {
          clean = await this.sandbox.cleanup(String(job.id));
        } catch {
          /* The persisted slot remains fenced. */
        }
      }
      const change = this.db.transaction(() => {
        const current = incident(this.db, String(job.incident_id));
        const status =
          job.status === "queued" || job.status === "running" ? "interrupted" : String(job.status);
        this.db.connection
          .prepare(
            "UPDATE validations SET status=?,cleanup_status=?,finished_at=coalesce(finished_at,?),check_outcomes=coalesce(check_outcomes,?) WHERE id=?",
          )
          .run(
            status,
            clean ? "clean" : "unresolved",
            at,
            JSON.stringify({ reason: "interrupted" }),
            String(job.id),
          );
        if (current.state === "VALIDATING" && current.validation === job.id)
          return advance(
            this.db,
            current,
            "VALIDATION_FAILED",
            "validation.interrupted",
            "Interrupted sandbox cannot authorize recovery",
            at,
            String(job.id),
            { clean },
          );
      });
      if (change) this.publish(change);
    }
    const diagnosing = this.db.connection
      .prepare("SELECT id FROM incidents WHERE state='DIAGNOSING'")
      .all();
    for (const { id } of diagnosing) {
      const change = this.db.transaction(() => {
        const current = incident(this.db, String(id));
        this.db.connection
          .prepare(
            "UPDATE analyses SET outcome='interrupted',finished_at=?,result=? WHERE incident_id=? AND outcome IN ('queued','running')",
          )
          .run(at, JSON.stringify({ reason: "interrupted" }), current.id);
        return advance(
          this.db,
          current,
          "AI_UNAVAILABLE",
          "analysis.interrupted",
          "Interrupted diagnosis was invalidated",
          at,
          current.analysis ?? undefined,
        );
      });
      this.publish(change);
    }
    this.db.connection
      .prepare(
        "UPDATE provider_usage SET outcome='interrupted',finished_at=? WHERE outcome='reserved'",
      )
      .run(at);
    for (const row of this.db.connection
      .prepare("SELECT id,state,active_recovery_id FROM incidents WHERE closed_at IS NULL")
      .all())
      if (
        (interruptedRecoveryStates as readonly string[]).includes(String(row.state)) &&
        typeof row.active_recovery_id === "string"
      )
        this.recovery.fence(String(row.id), row.active_recovery_id, "process_interrupted");
  }

  diagnose(
    id: string,
    payload: { mode: "fixture" | "live"; version: number },
    key: string,
    path: string,
  ) {
    return this.admit(path, key, payload, () => {
      const current = incident(this.db, id);
      requireVersion(current, payload.version);
      if (!diagnosingFrom.has(current.state))
        throw new HttpError(409, "INVALID_TRANSITION", "Incident is not ready for diagnosis");
      if (payload.mode === "live" && !this.options.allowLive)
        throw new HttpError(403, "LIVE_NOT_APPROVED", "Live diagnosis has no developer approval");
      this.freeSlot();
      const request = snapshotEvidence(this.db, current, payload.mode, randomUUID());
      const at = this.now();
      const scenario = this.db.snapshot().scenario;
      this.db.connection
        .prepare(
          "INSERT INTO analyses (id,incident_id,mode,outcome,baseline_revision,evidence_ids,provenance,started_at) VALUES (?,?,?,'running',?,?,?,?)",
        )
        .run(
          request.correlationId,
          id,
          request.mode,
          request.configRevision,
          JSON.stringify(request.evidence.map((item) => item.id)),
          JSON.stringify({ mode: request.mode }),
          at,
        );
      this.db.connection
        .prepare(
          "UPDATE incidents SET active_analysis_id=?,active_proposal_id=NULL,active_validation_id=NULL,active_recovery_id=NULL WHERE id=?",
        )
        .run(request.correlationId, id);
      const event = advance(
        this.db,
        current,
        "DIAGNOSING",
        "analysis.started",
        "Bounded incident diagnosis started",
        at,
        request.correlationId,
        { revision: request.configRevision, evidenceCount: request.evidence.length },
        request.mode,
      );
      const execute = async () => {
        let result: Awaited<ReturnType<Gateway["runDiagnosis"]>> | undefined;
        try {
          result = await this.gateway.runDiagnosis(
            request,
            (value) => validateDiagnosis(request, value, this.options.secrets ?? []),
            this.stop.signal,
          );
        } catch {
          /* Record a safe unavailable outcome rather than an upstream error body. */
        }
        const event = this.db.transaction(() => {
          const latest = incident(this.db, id);
          if (
            latest.state !== "DIAGNOSING" ||
            latest.analysis !== request.correlationId ||
            latest.version !== current.version + 1
          )
            return;
          const target = this.db.snapshot(),
            end = this.now();
          const stable =
            target.epoch === request.epoch &&
            target.configRevision === request.configRevision &&
            target.scenario === scenario &&
            sameConfig(target.config, request.config);
          if (!stable || !result?.ok || this.stop.signal.aborted) {
            const reason = !stable
              ? "stale_target"
              : this.stop.signal.aborted
                ? "interrupted"
                : "ai_unavailable";
            this.db.connection
              .prepare("UPDATE analyses SET outcome=?,finished_at=?,result=? WHERE id=?")
              .run(
                reason === "interrupted" ? "interrupted" : "unavailable",
                end,
                JSON.stringify({ reason, reasons: result && !result.ok ? result.reasons : [] }),
                request.correlationId,
              );
            return advance(
              this.db,
              latest,
              "AI_UNAVAILABLE",
              "analysis.unavailable",
              "Diagnosis did not produce an eligible current proposal",
              end,
              request.correlationId,
              { reason },
              request.mode,
            );
          }
          const diagnosis = result.output;
          const candidateId = randomUUID(),
            after = { ...request.config, [diagnosis.change.field]: diagnosis.change.value };
          const identity = candidateDigest(
            candidateId,
            request.correlationId,
            id,
            request.epoch,
            request.configRevision,
            request.config,
            after,
            diagnosis.evidenceIds,
          );
          this.db.connection
            .prepare(
              "UPDATE analyses SET outcome='valid',finished_at=?,result=?,provenance=? WHERE id=?",
            )
            .run(
              end,
              JSON.stringify({
                scenario,
                fault: request.fault,
                diagnosis,
                attempts: result.attempts,
              }),
              JSON.stringify(result.source),
              request.correlationId,
            );
          this.db.connection
            .prepare(
              'INSERT INTO proposals (id,analysis_id,candidate_digest,epoch,base_revision,field,"before","after",baseline_config,candidate_config) VALUES (?,?,?,?,?,?,?,?,?,?)',
            )
            .run(
              candidateId,
              request.correlationId,
              identity,
              request.epoch,
              request.configRevision,
              diagnosis.change.field,
              JSON.stringify(request.config[diagnosis.change.field]),
              JSON.stringify(diagnosis.change.value),
              JSON.stringify(request.config),
              JSON.stringify(after),
            );
          this.db.connection
            .prepare("UPDATE incidents SET active_proposal_id=? WHERE id=?")
            .run(candidateId, id);
          return advance(
            this.db,
            latest,
            "PROPOSED",
            "proposal.created",
            "Validated diagnosis and immutable candidate recorded",
            end,
            request.correlationId,
            {
              proposalId: candidateId,
              provider: result.source.provider,
              model: result.source.model,
              cached: result.source.cached,
            },
            request.mode,
          );
        });
        if (event) this.publish(event);
      };
      return this.receipt(event, request.correlationId, 202, execute);
    });
  }

  validate(
    id: string,
    proposalId: string,
    payload: { version: number },
    key: string,
    path: string,
  ) {
    return this.admit(path, key, payload, () => {
      const current = incident(this.db, id);
      requireVersion(current, payload.version);
      if (current.state !== "PROPOSED" && current.state !== "VALIDATION_FAILED")
        throw new HttpError(409, "INVALID_TRANSITION", "Incident is not ready for validation");
      this.freeSlot();
      const item = currentCandidate(this.db, current, proposalId);
      if (
        this.db.connection
          .prepare("SELECT id FROM recovery_attempts WHERE proposal_id=?")
          .get(item.id)
      )
        throw new HttpError(409, "INVALID_TRANSITION", "Candidate was already consumed");
      if (!this.sandbox.image)
        throw new HttpError(
          503,
          "LOCAL_UNAVAILABLE",
          "A fixed local sandbox image has not been configured",
        );
      const job = randomUUID(),
        at = this.now();
      const input = manifest(item, job, this.sandbox.image);
      const manifestDigest = digest(JSON.stringify(input));
      this.db.connection
        .prepare(
          "INSERT INTO validations (id,proposal_id,epoch,revision,candidate_digest,manifest_digest,image_digest,check_version,status,cleanup_status,started_at) VALUES (?,?,?,?,?,?,?,?,'queued','pending',?)",
        )
        .run(
          job,
          item.id,
          item.epoch,
          item.revision,
          item.digest,
          manifestDigest,
          input.image,
          input.checkVersion,
          at,
        );
      this.db.connection
        .prepare("UPDATE incidents SET active_validation_id=? WHERE id=?")
        .run(job, id);
      const event = advance(
        this.db,
        current,
        "VALIDATING",
        "validation.queued",
        "Isolated validation slot reserved",
        at,
        job,
        { proposalId },
      );
      const execute = async () => {
        const running = this.db.transaction(() => {
          const latest = incident(this.db, id);
          if (latest.state !== "VALIDATING" || latest.validation !== job) return false;
          this.db.connection
            .prepare("UPDATE validations SET status='running' WHERE id=? AND status='queued'")
            .run(job);
          return true;
        });
        if (!running) return;
        this.publish(
          audit(this.db, "validation.running", {
            topic: "incident.changed",
            at: this.now(),
            incidentId: id,
            operationId: job,
            source: "sandbox",
            summary: "Isolated validation began",
          }),
        );
        let result: SandboxResult;
        try {
          result = await this.sandbox.run(input, this.stop.signal);
        } catch {
          result = { engine: "docker", status: "failed", cleanup: "unresolved", exitCode: null };
        }
        const event = this.db.transaction(() => {
          const latest = incident(this.db, id);
          if (
            latest.state !== "VALIDATING" ||
            latest.validation !== job ||
            latest.version !== current.version + 1
          )
            return;
          const checked = checkResult(input, result),
            end = this.now();
          let currentBinding = true;
          try {
            currentCandidate(this.db, latest, proposalId);
          } catch {
            currentBinding = false;
          }
          const reason = this.stop.signal.aborted
            ? "interrupted"
            : !currentBinding
              ? "stale_target"
              : checked.reason;
          const passed = reason === null;
          this.db.connection
            .prepare(
              "UPDATE validations SET status=?,cleanup_status=?,finished_at=?,check_outcomes=? WHERE id=?",
            )
            .run(
              passed ? "passed" : reason === "interrupted" ? "interrupted" : "failed",
              result.cleanup,
              end,
              JSON.stringify({
                reason,
                report: checked.report,
                engine: result.engine,
                exitCode: result.exitCode,
                limits: result.limits ?? null,
              }),
              job,
            );
          return advance(
            this.db,
            latest,
            passed ? "AWAITING_APPROVAL" : "VALIDATION_FAILED",
            passed ? "validation.passed" : "validation.failed",
            passed
              ? "Exact candidate passed baseline, effect and regression checks"
              : "Sandbox result cannot authorize recovery",
            end,
            job,
            { reason, engine: result.engine },
            result.engine,
          );
        });
        if (event) this.publish(event);
      };
      return this.receipt(event, job, 202, execute);
    });
  }

  decide(id: string, validationId: string, payload: Decision, key: string, path: string) {
    return this.admit(path, key, payload, () => {
      const current = incident(this.db, id);
      requireVersion(current, payload.version);
      if (current.state !== "AWAITING_APPROVAL" || current.validation !== validationId)
        throw new HttpError(409, "INVALID_TRANSITION", "Validation is not awaiting a decision");
      const item = currentCandidate(this.db, current, payload.proposalId);
      const validation = this.passed(current, item, validationId);
      if (
        validation.manifest_digest !== payload.manifestDigest ||
        item.revision !== payload.targetRevision
      )
        throw new HttpError(
          409,
          "STALE_TARGET",
          "Decision does not match the exact validated revision",
        );
      if (
        this.db.connection
          .prepare("SELECT id FROM decisions WHERE validation_id=?")
          .get(validationId) ||
        this.db.connection
          .prepare("SELECT id FROM recovery_attempts WHERE proposal_id=?")
          .get(item.id)
      )
        throw new HttpError(409, "INVALID_TRANSITION", "Decision or execution already exists");
      const decisionId = randomUUID(),
        at = this.now();
      this.db.connection
        .prepare(
          "INSERT INTO decisions (id,validation_id,actor,decision,incident_version,created_at) VALUES (?,?,'local_operator',?,?,?)",
        )
        .run(decisionId, validationId, payload.decision, current.version, at);
      if (payload.decision === "reject")
        return this.receipt(
          advance(
            this.db,
            current,
            "REJECTED",
            "decision.rejected",
            "Local operator rejected the candidate",
            at,
            decisionId,
            undefined,
            "operator",
          ),
          decisionId,
          200,
        );
      const attemptId = randomUUID();
      this.db.connection
        .prepare(
          "INSERT INTO recovery_attempts (id,decision_id,proposal_id,step,created_at,updated_at) VALUES (?,?,?,'APPROVED',?,?)",
        )
        .run(attemptId, decisionId, item.id, at, at);
      this.db.connection
        .prepare("UPDATE incidents SET active_recovery_id=? WHERE id=?")
        .run(attemptId, id);
      const result = this.receipt(
        advance(
          this.db,
          current,
          "APPROVED",
          "decision.approved",
          "Local operator authorized the exact checked candidate",
          at,
          decisionId,
          { attemptId },
          "operator",
        ),
        attemptId,
        202,
        () => {
          if (!this.stop.signal.aborted)
            this.recovery.apply(id, attemptId, (active, candidateItem, checked) => {
              currentCandidate(this.db, active, candidateItem.id);
              this.passed(active, candidateItem, checked);
            });
        },
      );
      result.reply.data.decisionId = decisionId;
      return result;
    });
  }

  reconcile(
    id: string,
    attemptId: string,
    payload: { version: number },
    key: string,
    path: string,
  ) {
    return this.admit(path, key, payload, () => {
      const current = incident(this.db, id);
      requireVersion(current, payload.version);
      const events = this.recovery.reconcile(current, attemptId, this.now());
      const result = this.receipt(events.at(-1)!, attemptId, 202, () =>
        this.recovery.arm(id, attemptId),
      );
      result.events = events;
      return result;
    });
  }

  detail(id: string) {
    const current = incident(this.db, id);
    const analysis =
      current.analysis &&
      this.db.connection
        .prepare(
          "SELECT id,mode,outcome,baseline_revision AS baselineRevision,provenance,result,started_at AS startedAt,finished_at AS finishedAt FROM analyses WHERE id=? AND incident_id=?",
        )
        .get(current.analysis, id);
    const item = current.proposal ? candidate(this.db, current, current.proposal) : null;
    const validation =
      current.validation &&
      item &&
      this.db.connection
        .prepare(
          "SELECT id,status,revision,manifest_digest AS manifestDigest,image_digest AS image,check_version AS checkVersion,cleanup_status AS cleanup,check_outcomes AS outcomes,started_at AS startedAt,finished_at AS finishedAt FROM validations WHERE id=? AND proposal_id=?",
        )
        .get(current.validation, item.id);
    const decision =
      validation &&
      this.db.connection
        .prepare("SELECT id,decision,created_at AS createdAt FROM decisions WHERE validation_id=?")
        .get(String(validation.id));
    const execution =
      current.recovery &&
      item &&
      decision &&
      this.db.connection
        .prepare(
          "SELECT id,step,prior_revision AS priorRevision,applied_revision AS appliedRevision,applied_at AS appliedAt,verification_deadline AS deadline,result FROM recovery_attempts WHERE id=? AND proposal_id=? AND decision_id=?",
        )
        .get(current.recovery, item.id, String(decision.id));
    const rollback =
      execution &&
      this.db.connection
        .prepare(
          "SELECT restored_revision AS restoredRevision,config_outcome AS configOutcome,health_outcome AS healthOutcome,reason FROM rollbacks WHERE recovery_id=?",
        )
        .get(String(execution.id));
    const actionsAllowed: string[] = [];
    if (diagnosingFrom.has(current.state)) actionsAllowed.push("diagnose");
    if (current.state === "PROPOSED" || current.state === "VALIDATION_FAILED")
      actionsAllowed.push("validate");
    if (current.state === "AWAITING_APPROVAL") actionsAllowed.push("approve", "reject");
    if (current.state === "RECONCILIATION_REQUIRED") actionsAllowed.push("reconcile");
    return {
      latestAnalysis: analysis
        ? {
            ...analysis,
            provenance: JSON.parse(String(analysis.provenance)),
            result: JSON.parse(String(analysis.result)),
          }
        : null,
      proposal: item
        ? {
            id: item.id,
            analysisId: item.analysis,
            expectedRevision: item.revision,
            epoch: item.epoch,
            digest: item.digest,
            field: item.field,
            before: item.before[item.field],
            after: item.after[item.field],
            explanation: DiagnosisOutput.parse(item.diagnosis).explanation,
            expectedImprovement: item.diagnosis.expectedImprovement,
            risks: item.diagnosis.risks,
            checks: ["baseline", "candidate", "regression"],
            source: item.source,
          }
        : null,
      validation: validation
        ? { ...validation, outcomes: JSON.parse(String(validation.outcomes)) }
        : null,
      decision: decision || null,
      recovery: execution
        ? { ...execution, result: JSON.parse(String(execution.result)), rollback: rollback || null }
        : null,
      actionsAllowed,
    };
  }

  private passed(current: Case, item: Candidate, id: string) {
    const validation = this.db.connection
      .prepare("SELECT * FROM validations WHERE id=? AND proposal_id=?")
      .get(id, item.id);
    if (
      current.validation !== id ||
      validation?.status !== "passed" ||
      validation.cleanup_status !== "clean" ||
      validation.revision !== item.revision ||
      validation.epoch !== item.epoch ||
      validation.candidate_digest !== item.digest ||
      validation.check_version !== "checks-v1" ||
      !LocalImage.safeParse(validation.image_digest).success ||
      validation.image_digest !== this.sandbox.image
    )
      throw new HttpError(
        409,
        "INVALID_TRANSITION",
        "Exact candidate lacks a passing current sandbox result",
      );
    const input = manifest(item, id, String(validation.image_digest));
    const outcome = JSON.parse(String(validation.check_outcomes));
    const checked = checkResult(input, { ...outcome, status: "complete", cleanup: "clean" });
    if (validation.manifest_digest !== digest(JSON.stringify(input)) || checked.reason !== null)
      throw new HttpError(409, "INVALID_TRANSITION", "Sandbox report no longer verifies");
    return validation;
  }

  private freeSlot() {
    const row = this.db.connection
      .prepare(
        "SELECT id,cleanup_status FROM validations WHERE status IN ('queued','running') OR cleanup_status<>'clean' LIMIT 1",
      )
      .get();
    if (row)
      throw new HttpError(
        row.cleanup_status === "unresolved" ? 503 : 409,
        row.cleanup_status === "unresolved" ? "LOCAL_UNAVAILABLE" : "OPERATION_BUSY",
        "Validation or cleanup already owns the sandbox slot",
      );
  }
  private receipt(
    event: Change,
    operationId: string,
    status: Reply["status"],
    execute?: Operation["execute"],
  ): Operation {
    return {
      reply: {
        status,
        data: {
          operationId,
          incidentId: event.incidentId!,
          state: event.state!,
          version: event.version!,
        },
      },
      events: [event],
      execute,
    };
  }
  private admit(path: string, key: string, payload: unknown, work: () => Operation) {
    if (this.stop.signal.aborted)
      throw new HttpError(503, "LOCAL_UNAVAILABLE", "Workflow is stopping");
    const plan = this.db.transaction(() => {
      const { receipt, fingerprint } = readReceipt(this.db, path, key, payload);
      if (receipt) return { reply: receipt as Reply, events: [] } satisfies Operation;
      const fresh = work();
      saveReceipt(this.db, path, key, fingerprint, fresh.reply, this.now(), fresh.reply.status);
      return fresh;
    });
    plan.events.forEach(this.publish);
    if ("execute" in plan && plan.execute) {
      const task = Promise.resolve()
        .then(plan.execute)
        .catch(() => {
          console.error(JSON.stringify({ event: "workflow_worker_failed" }));
        });
      this.jobs.add(task);
      void task.finally(() => this.jobs.delete(task));
    }
    return plan.reply;
  }
}
