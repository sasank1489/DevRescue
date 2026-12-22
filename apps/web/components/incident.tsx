"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  FlaskConical,
  ScanSearch,
  Search,
  ShieldCheck,
} from "lucide-react";
import type { Client } from "../lib/api";
import { pagePath } from "../lib/api";
import { useAction, usePage } from "../lib/actions";
import { canDecide, isCurrent, label, stateTone, when } from "../lib/presentation";
import {
  Detail,
  type Demo,
  Evidence,
  type Incident,
  type IncidentDetail,
  Incidents,
  Receipt,
  Timeline,
} from "../lib/schema";
import { useResource } from "../lib/sync";
import { Badge, Button, Card, Empty, Modal, Pager, Problem } from "./ui";
import { DataTable } from "./views";

const pathFor = (id: string) => "/incidents/" + id;

export function IncidentList({ client, mark }: { client: Client; mark: string }) {
  const page = usePage<string>();
  const list = useResource(client, pagePath("/incidents", "cursor", page.current), Incidents, mark);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const visible =
    list.data?.items.filter(
      (item) =>
        (filter === "all" ||
          (filter === "active" ? item.closedAt === null : item.state === "RECOVERED")) &&
        [item.id, "inc-" + item.id.slice(0, 8), label(item.state), "synthetic service"].some(
          (field) => field.toLowerCase().includes(query.trim().toLowerCase()),
        ),
    ) ?? [];
  return (
    <Card
      title="Incident records"
      detail="Filter the current page or browse older persisted incidents"
    >
      <div className="control-row padded">
        <label className="field">
          <span>
            <Search size={14} /> Search this page
          </span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ID or state"
          />
        </label>
        <label className="field">
          Lifecycle filter
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All states</option>
            <option value="active">Active</option>
            <option value="recovered">Recovered</option>
          </select>
        </label>
      </div>
      {list.error !== undefined ? (
        <Problem error={list.error} />
      ) : visible.length ? (
        <DataTable items={visible} />
      ) : (
        <Empty loading={list.loading}>
          {list.loading
            ? "Loading incidents…"
            : list.data?.items.length
              ? "No matches on this page."
              : "No incidents recorded."}
        </Empty>
      )}
      <Pager previous={page.previous} next={page.next(list.data?.nextCursor)} />
    </Card>
  );
}

function TimelineView({ id, client, mark }: { id: string; client: Client; mark: string }) {
  const page = usePage<number>();
  const timeline = useResource(
    client,
    pagePath(pathFor(id) + "/timeline", "afterSeq", page.current, 30),
    Timeline,
    mark,
  );
  return (
    <Card title="Audit timeline" detail="Persisted events in recorded order">
      {timeline.error !== undefined ? (
        <Problem error={timeline.error} />
      ) : timeline.data?.items.length ? (
        <ol className="timeline">
          {timeline.data.items.map((item) => (
            <li key={item.seq}>
              <div>
                <time dateTime={item.occurredAt}>{when(item.occurredAt)}</time>
                <span className="mono">#{item.seq}</span>
              </div>
              <div>
                <strong>{label(item.type)}</strong>
                <p>{item.summary}</p>
                <small>
                  {label(item.source)} · {label(item.actor)}
                </small>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Empty loading={timeline.loading}>
          {timeline.loading ? "Loading timeline…" : "No recorded events on this page."}
        </Empty>
      )}
      <Pager previous={page.previous} next={page.next(timeline.data?.nextAfterSeq)} />
    </Card>
  );
}

function EvidenceView({ id, client, mark }: { id: string; client: Client; mark: string }) {
  const page = usePage<string>();
  const evidence = useResource(
    client,
    pagePath(pathFor(id) + "/evidence", "after", page.current, 24),
    Evidence,
    mark,
  );
  return (
    <Card title="Evidence" detail="Persisted monitoring probes and redacted structured logs">
      {evidence.error !== undefined ? (
        <Problem error={evidence.error} />
      ) : evidence.data?.items.length ? (
        <ul className="evidence-list">
          {evidence.data.items.map((item) => (
            <li key={item.id} id={"evidence-" + item.id} tabIndex={-1}>
              <div className="row-wrap">
                <Badge
                  tone={
                    item.kind === "probe"
                      ? item.payload.outcome === "healthy"
                        ? "good"
                        : "bad"
                      : "neutral"
                  }
                >
                  {item.kind === "probe" ? label(item.payload.outcome) : label(item.payload.code)}
                </Badge>
                <time dateTime={item.observedAt}>{when(item.observedAt)}</time>
                <small>Revision {item.revision}</small>
              </div>
              {item.kind === "probe" ? (
                <p>
                  {item.payload.legs
                    .map(
                      (leg) =>
                        label(leg.leg) +
                        " " +
                        (leg.code ? label(leg.code) : label(leg.outcome)) +
                        " (" +
                        leg.elapsedMs +
                        " ms)",
                    )
                    .join(" · ")}
                </p>
              ) : (
                <p>
                  {label(item.payload.severity)} · {item.payload.message}
                </p>
              )}
              <small className="mono long-id">
                Evidence ID {item.id} · correlation {item.correlationId}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <Empty loading={evidence.loading}>
          {evidence.loading ? "Loading evidence…" : "No evidence on this page."}
        </Empty>
      )}
      <Pager previous={page.previous} next={page.next(evidence.data?.nextCursor)} />
    </Card>
  );
}

function Diagnosis({
  incident,
  mode,
  canRun,
  run,
}: {
  incident: IncidentDetail;
  mode: "fixture" | "live";
  canRun: boolean;
  run: () => void;
}) {
  const analysis = incident.latestAnalysis;
  const result = analysis?.result;
  const answer = result && "diagnosis" in result ? result.diagnosis : undefined;
  return (
    <Card
      title="Diagnosis"
      detail="Probable cause based on recorded evidence"
      icon={<ScanSearch size={17} />}
      action={
        <Button disabled={!canRun} onClick={run}>
          <ScanSearch size={15} />{" "}
          {incident.state === "DIAGNOSING" ? "Diagnosing…" : "Request " + mode + " diagnosis"}
        </Button>
      }
    >
      {!analysis ? (
        <Empty>No diagnosis has been requested.</Empty>
      ) : (
        <div className="stack padded">
          <div className="row-wrap">
            <Badge tone="accent">
              {analysis.mode === "fixture" ? "Fixture diagnosis · local" : "Live AI diagnosis"}
            </Badge>
            {analysis.provenance.provider && (
              <span>
                {analysis.provenance.provider} · {analysis.provenance.model}
              </span>
            )}
            {analysis.provenance.cached !== undefined && (
              <Badge dot={false}>
                {analysis.provenance.cached ? "Cache hit" : "Fresh execution"}
              </Badge>
            )}
          </div>
          {answer ? (
            <>
              <div>
                <h3>{answer.probableCause}</h3>
                <p className="muted">{answer.explanation}</p>
              </div>
              <dl className="facts compact">
                <div>
                  <dt>Affected component</dt>
                  <dd>{label(answer.component)}</dd>
                </div>
                <div>
                  <dt>Uncertainty</dt>
                  <dd>{answer.uncertainty}</dd>
                </div>
                <div>
                  <dt>Investigation</dt>
                  <dd>{answer.investigation}</dd>
                </div>
                {answer.alternatives.length > 0 && (
                  <div>
                    <dt>Alternatives</dt>
                    <dd>{answer.alternatives.join(" · ")}</dd>
                  </div>
                )}
              </dl>
              <div>
                <h3>Supporting evidence</h3>
                <ul className="inline-ids">
                  {answer.evidenceIds.map((id) => (
                    <li className="mono long-id" key={id}>
                      {id}
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : analysis.outcome === "running" ? (
            <Empty loading>Diagnosis is in progress…</Empty>
          ) : (
            <div className="callout" role="status">
              <Badge tone="bad">AI unavailable</Badge>
              {result && "reason" in result && (
                <p>
                  {[result.reason, ...(result.reasons ?? [])].map(label).join(" · ")}. No usable
                  candidate was produced.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

function Proposal({
  incident,
  current,
  disabled,
  validate,
}: {
  incident: IncidentDetail;
  current: boolean;
  disabled: boolean;
  validate: () => void;
}) {
  const proposed = incident.proposal;
  return (
    <Card
      title="Recovery proposal"
      detail="A candidate needs an isolated check and an explicit operator decision"
    >
      {!proposed ? (
        <Empty>No candidate has been generated.</Empty>
      ) : (
        <div className="stack padded">
          <div className="row-wrap">
            <Badge tone="accent">
              {proposed.field === "requestTimeoutMs" ? "Request timeout" : "Readiness mode"}
            </Badge>
            <Badge tone={current ? "neutral" : "warn"}>
              {current
                ? "Revision " + proposed.expectedRevision
                : incident.recovery?.appliedRevision
                  ? "Bound to prior revision " + proposed.expectedRevision
                  : "Stale or unavailable target"}
            </Badge>
          </div>
          <Comparison proposal={proposed} />
          <p>{proposed.expectedImprovement}</p>
          <p className="muted">{proposed.explanation}</p>
          <div>
            <h3>Known risks</h3>
            <ul className="plain-list">
              {proposed.risks.map((risk) => (
                <li key={risk}>{risk}</li>
              ))}
            </ul>
          </div>
          <dl className="facts compact">
            <div>
              <dt>Candidate</dt>
              <dd className="mono long-id">{proposed.id}</dd>
            </div>
            <div>
              <dt>Associated diagnosis</dt>
              <dd className="mono long-id">{proposed.analysisId}</dd>
            </div>
            <div>
              <dt>Validation</dt>
              <dd>{incident.validation ? label(incident.validation.status) : "Not requested"}</dd>
            </div>
          </dl>
          <div>
            <Button intent="primary" disabled={disabled} onClick={validate}>
              <FlaskConical size={16} /> Start sandbox validation
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
function Comparison({ proposal }: { proposal: NonNullable<IncidentDetail["proposal"]> }) {
  const format = (value: number | string) =>
    typeof value === "number" ? value + " ms" : label(value);
  return (
    <div className="comparison">
      <div>
        <span>Current value</span>
        <b>{format(proposal.before)}</b>
      </div>
      <ArrowRight aria-hidden size={19} />
      <div>
        <span>Proposed value</span>
        <b>{format(proposal.after)}</b>
      </div>
    </div>
  );
}

const validationReasons: Record<string, string> = {
  unavailable:
    "Docker is unavailable. Check that Docker Desktop is running and the configured image is present.",
  candidate_failed: "The candidate left the original failure unresolved.",
  baseline_not_reproduced: "The expected failure did not reproduce in the sandbox.",
  baseline_mismatch: "The baseline result did not match the recorded incident.",
  regression_failed: "An unaffected-path regression check failed.",
  stale_target: "The target changed before validation completed.",
  timeout: "Validation reached its execution deadline.",
  interrupted: "Validation was interrupted. Check the cleanup status before retrying.",
  invalid_output: "The validator returned a malformed or unbound result.",
  cleanup_unresolved: "Container cleanup is unresolved. New validations remain blocked.",
  isolation_rejected: "The container did not pass the required isolation checks.",
};

function SandboxResult({
  validation,
  proposal,
  configured,
}: {
  validation: IncidentDetail["validation"];
  proposal: IncidentDetail["proposal"];
  configured?: boolean;
}) {
  const outcomes = validation?.outcomes;
  const report = outcomes?.report;
  return (
    <Card
      title="Sandbox validation"
      detail="Baseline reproduction, candidate verification, and regression"
    >
      {!validation ? (
        <Empty>
          {configured === false
            ? "Docker validation unavailable. Configure the approved local validation image."
            : "No sandbox validation has run for the current candidate."}
        </Empty>
      ) : (
        <div className="padded stack">
          <div className="row-wrap" role="status">
            <Badge
              tone={
                validation.status === "passed"
                  ? "good"
                  : validation.status === "failed"
                    ? "bad"
                    : "warn"
              }
            >
              {label(validation.status)}
            </Badge>
            <Badge>
              {outcomes?.engine === "docker"
                ? outcomes.exitCode == null
                  ? "Docker attempt"
                  : "Actual Docker execution"
                : outcomes?.engine === "mock"
                  ? "Mocked transport"
                  : "No execution result yet"}
            </Badge>
            <span className="muted">Cleanup {label(validation.cleanup)}</span>
          </div>
          {outcomes?.reason && (
            <p role="status">{validationReasons[outcomes.reason] ?? label(outcomes.reason)}</p>
          )}
          {report && (
            <div className="leg-list">
              {(["baseline", "candidate", "regression"] as const).map((check) => (
                <div key={check}>
                  <span>{label(check)}</span>
                  <Badge
                    tone={
                      report[check].code === "OK" ? "good" : check === "baseline" ? "warn" : "bad"
                    }
                  >
                    {label(report[check].code)}
                  </Badge>
                  <small>{report[check].elapsedMs} ms</small>
                </div>
              ))}
            </div>
          )}
          <dl className="facts compact">
            <div>
              <dt>Validation job</dt>
              <dd className="mono long-id">{validation.id}</dd>
            </div>
            <div>
              <dt>Candidate</dt>
              <dd className="mono long-id">{proposal?.id ?? "—"}</dd>
            </div>
            <div>
              <dt>Candidate digest</dt>
              <dd className="mono long-id">{proposal?.digest ?? "—"}</dd>
            </div>
            <div>
              <dt>Validated revision</dt>
              <dd>{validation.revision}</dd>
            </div>
            <div>
              <dt>Container exit status</dt>
              <dd>{outcomes?.exitCode ?? "—"}</dd>
            </div>
            <div>
              <dt>Validation duration</dt>
              <dd>
                {validation.startedAt != null && validation.finishedAt != null
                  ? Math.max(0, validation.finishedAt - validation.startedAt) + " ms"
                  : "—"}
              </dd>
            </div>
            {outcomes?.limits && (
              <div>
                <dt>Inspected limits</dt>
                <dd>
                  {outcomes.limits.memoryBytes / 1048576} MiB · {outcomes.limits.nanoCpus / 1e9} CPU
                  · {outcomes.limits.pids} processes
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </Card>
  );
}

function RecoveryStatus({
  incident,
  onReconcile,
  pending,
}: {
  incident: IncidentDetail;
  onReconcile: () => void;
  pending: boolean;
}) {
  const recovery = incident.recovery;
  const decision = incident.decision;
  const result = recovery?.result;
  return (
    <Card
      title="Operator decision and recovery"
      detail="Live verification and rollback follow the persisted attempt"
    >
      <div className="padded stack" role="status">
        <div className="row-wrap">
          {decision && (
            <Badge tone={decision.decision === "approve" ? "good" : "warn"}>
              Operator {decision.decision === "approve" ? "approved" : "rejected"} ·{" "}
              {when(decision.createdAt)}
            </Badge>
          )}
          {recovery && (
            <Badge tone={stateTone(recovery.step)}>
              {recovery.step === "APPROVED" ? "Recovery queued" : label(recovery.step)}
            </Badge>
          )}
        </div>
        {!decision && !recovery && <span className="muted">No operator decision recorded.</span>}
        {recovery && (
          <dl className="facts compact">
            <div>
              <dt>Applied revision</dt>
              <dd>{recovery.appliedRevision ?? "Awaiting apply"}</dd>
            </div>
            <div>
              <dt>Applied time</dt>
              <dd>{when(recovery.appliedAt)}</dd>
            </div>
            {result?.streak !== undefined && (
              <div>
                <dt>Consecutive healthy probes</dt>
                <dd>{result.streak} / 3</dd>
              </div>
            )}
            {(result?.ids?.length ?? 0) > 0 && (
              <div>
                <dt>Applied or restored revision observed</dt>
                <dd>
                  {result?.ids?.length} persisted verification{" "}
                  {result?.ids?.length === 1 ? "sample" : "samples"}
                </dd>
              </div>
            )}
            {result?.reason && (
              <div>
                <dt>Reason</dt>
                <dd>{label(result.reason)}</dd>
              </div>
            )}
            {recovery.rollback && (
              <>
                <div>
                  <dt>Rollback configuration</dt>
                  <dd>
                    <Badge tone={recovery.rollback.configOutcome === "restored" ? "good" : "bad"}>
                      {label(recovery.rollback.configOutcome)}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt>Restored revision</dt>
                  <dd>{recovery.rollback.restoredRevision ?? "—"}</dd>
                </div>
                <div>
                  <dt>Post-rollback service health</dt>
                  <dd>
                    <Badge
                      tone={
                        recovery.rollback.healthOutcome === "healthy"
                          ? "good"
                          : recovery.rollback.healthOutcome === "unhealthy"
                            ? "bad"
                            : "warn"
                      }
                    >
                      {label(recovery.rollback.healthOutcome)}
                    </Badge>
                  </dd>
                </div>
                {recovery.rollback.reason && (
                  <div>
                    <dt>Rollback reason</dt>
                    <dd>{label(recovery.rollback.reason)}</dd>
                  </div>
                )}
              </>
            )}
          </dl>
        )}
        {incident.actionsAllowed.includes("reconcile") && (
          <div>
            <Button disabled={pending} onClick={onReconcile}>
              Review reconciliation
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

type Review = { operation: "approve" | "reject" | "reconcile"; version: number };

export function IncidentView({
  id,
  client,
  mark,
  demo,
  sandboxConfigured,
  mode,
  refresh,
}: {
  id: string;
  client: Client;
  mark: string;
  demo?: Demo;
  sandboxConfigured?: boolean;
  mode: "fixture" | "live";
  refresh: () => void;
}) {
  const detail = useResource(client, pathFor(id), Detail, mark);
  const action = useAction(refresh);
  const [review, setReview] = useState<Review>();
  if (detail.error !== undefined) return <Problem error={detail.error} onRefresh={refresh} />;
  if (!detail.data) return <Empty loading>Loading incident detail…</Empty>;
  const { incident } = detail.data;
  const { proposal, validation, recovery } = incident;
  const current = isCurrent(incident, demo);
  const reviewAllowed =
    review &&
    review.version === incident.version &&
    (review.operation === "reconcile"
      ? Boolean(recovery && incident.actionsAllowed.includes("reconcile"))
      : canDecide(incident, demo, review.operation));
  function post(suffix: string, body: object) {
    void action.run(() => client.post(pathFor(id) + suffix, body, Receipt));
  }
  function confirm() {
    if (!reviewAllowed || !review) return;
    setReview(undefined);
    if (review.operation === "reconcile" && recovery) {
      post("/recoveries/" + recovery.id + "/reconcile", { version: review.version });
    } else if (proposal && validation) {
      post("/validations/" + validation.id + "/decision", {
        decision: review.operation,
        proposalId: proposal.id,
        manifestDigest: validation.manifestDigest,
        targetRevision: proposal.expectedRevision,
        version: review.version,
      });
    }
  }
  return (
    <div className="stack">
      <div className="row-wrap">
        <a className="subtle-link" href="#incidents">
          <ArrowLeft size={15} /> All incidents
        </a>
        <span className="mono long-id">{incident.id}</span>
        <Badge tone={stateTone(incident.state)}>{label(incident.state)}</Badge>
      </div>
      <Card title="Incident summary" detail="Local synthetic demo service · recorded detection">
        <dl className="facts padded">
          <div>
            <dt>Detected</dt>
            <dd>{when(incident.openedAt)}</dd>
          </div>
          <div>
            <dt>Latest activity</dt>
            <dd>{when(incident.latestActivityAt)}</dd>
          </div>
          <div>
            <dt>Detected revision</dt>
            <dd>{incident.detectedRevision ?? "—"}</dd>
          </div>
          <div>
            <dt>Current target revision</dt>
            <dd>{incident.targetRevision}</dd>
          </div>
          <div>
            <dt>Fixture epoch</dt>
            <dd>{incident.fixtureEpoch}</dd>
          </div>
          <div>
            <dt>Evidence</dt>
            <dd>
              {incident.evidenceSummary?.map((item) => item.count + " " + item.kind).join(" · ") ||
                "—"}
            </dd>
          </div>
        </dl>
      </Card>
      {action.error !== undefined && <Problem error={action.error} onRefresh={refresh} />}
      <div className="split-grid">
        <Diagnosis
          incident={incident}
          mode={mode}
          canRun={!action.pending && incident.actionsAllowed.includes("diagnose")}
          run={() => post("/analyses", { mode, version: incident.version })}
        />
        <Proposal
          incident={incident}
          current={current}
          disabled={
            action.pending ||
            !current ||
            sandboxConfigured === false ||
            !incident.actionsAllowed.includes("validate")
          }
          validate={() => {
            if (proposal)
              post("/proposals/" + proposal.id + "/validations", { version: incident.version });
          }}
        />
      </div>
      <div className="split-grid">
        <SandboxResult validation={validation} proposal={proposal} configured={sandboxConfigured} />
        <div className="stack">
          <Card
            title="Human approval"
            detail="Approval allows the checked change to update the live demo"
          >
            <div className="padded stack">
              <div className="row-wrap">
                <Button
                  intent="primary"
                  disabled={action.pending || !canDecide(incident, demo, "approve")}
                  onClick={() => setReview({ operation: "approve", version: incident.version })}
                >
                  <ShieldCheck size={16} /> Approve candidate
                </Button>
                <Button
                  intent="danger"
                  disabled={action.pending || !canDecide(incident, demo, "reject")}
                  onClick={() => setReview({ operation: "reject", version: incident.version })}
                >
                  Reject candidate
                </Button>
              </div>
              {!canDecide(incident, demo, "approve") && (
                <p className="muted">
                  {incident.decision
                    ? "A decision has already been recorded."
                    : validation?.status === "failed"
                      ? "Failed validation blocks approval."
                      : proposal && !current
                        ? "The candidate no longer matches the current target revision."
                        : "Approval requires a current candidate with a passing Docker validation and clean container cleanup."}
                </p>
              )}
            </div>
          </Card>
          <RecoveryStatus
            incident={incident}
            pending={action.pending}
            onReconcile={() => setReview({ operation: "reconcile", version: incident.version })}
          />
        </div>
      </div>
      <EvidenceView id={id} client={client} mark={mark} />
      <TimelineView id={id} client={client} mark={mark} />
      {review && (
        <Modal
          title={
            review.operation === "reconcile"
              ? "Reconcile this attempt?"
              : label(review.operation) + " this candidate?"
          }
          onClose={() => setReview(undefined)}
        >
          <div className="stack">
            {review.operation === "reconcile" ? (
              <p>
                The backend will reconcile this recorded attempt against known revisions and
                configuration. Ambiguous state remains fenced.
              </p>
            ) : (
              proposal && (
                <>
                  <p>
                    {review.operation === "approve"
                      ? "Confirmation permits a live configuration change on the local synthetic demo."
                      : "Confirmation records a rejection and ends this validation decision."}
                  </p>
                  <Comparison proposal={proposal} />
                  <dl className="facts compact">
                    <div>
                      <dt>Exact candidate</dt>
                      <dd className="mono long-id">{proposal.id}</dd>
                    </div>
                    <div>
                      <dt>Expected revision</dt>
                      <dd>{proposal.expectedRevision}</dd>
                    </div>
                    <div>
                      <dt>Validation evidence</dt>
                      <dd>
                        {validation?.status === "passed"
                          ? "Passed Docker baseline, candidate, and regression checks"
                          : "Unavailable"}
                      </dd>
                    </div>
                    <div>
                      <dt>Known risks</dt>
                      <dd>{proposal.risks.join(" · ")}</dd>
                    </div>
                  </dl>
                </>
              )
            )}
            {!reviewAllowed && (
              <p role="alert" className="muted">
                The incident or target changed. Close this dialog and review the latest state.
              </p>
            )}
            <div className="dialog-actions">
              <Button onClick={() => setReview(undefined)} autoFocus>
                Cancel
              </Button>
              <Button
                intent={review.operation === "reject" ? "danger" : "primary"}
                disabled={!reviewAllowed || action.pending}
                onClick={confirm}
              >
                Confirm{" "}
                {review.operation === "approve"
                  ? "approval"
                  : review.operation === "reject"
                    ? "rejection"
                    : "reconciliation"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function IncidentPicker({
  id,
  items,
  select,
}: {
  id?: string;
  items: Incident[];
  select: (value: string) => void;
}) {
  return (
    <label className="field picker">
      Incident
      <select value={id ?? ""} onChange={(event) => select(event.target.value)}>
        {!id && <option value="">No incident recorded</option>}
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            INC-{item.id.slice(0, 8).toUpperCase()} · {label(item.state)}
          </option>
        ))}
      </select>
    </label>
  );
}
export function AuditView({
  client,
  mark,
  items,
}: {
  client: Client;
  mark: string;
  items: Incident[];
}) {
  const [selected, select] = useState("");
  const id = items.find((item) => item.id === selected)?.id ?? items[0]?.id;
  return (
    <div className="stack">
      <IncidentPicker id={id} items={items} select={select} />
      {id ? (
        <TimelineView key={id} id={id} client={client} mark={mark} />
      ) : (
        <Card title="Audit timeline">
          <Empty>No incidents have recorded activity yet.</Empty>
        </Card>
      )}
    </div>
  );
}
export function SandboxView({
  client,
  mark,
  items,
  configured,
}: {
  client: Client;
  mark: string;
  items: Incident[];
  configured?: boolean;
}) {
  const [selected, select] = useState("");
  const id = items.find((item) => item.id === selected)?.id ?? items[0]?.id;
  return (
    <div className="stack">
      <IncidentPicker id={id} items={items} select={select} />
      {id ? (
        <SandboxRecord key={id} id={id} client={client} mark={mark} configured={configured} />
      ) : (
        <Card title="Sandbox status">
          <Empty>
            {configured
              ? "No incident has a validation record to display."
              : "Docker unavailable until an approved local image is configured."}
          </Empty>
        </Card>
      )}
    </div>
  );
}
function SandboxRecord({
  id,
  client,
  mark,
  configured,
}: {
  id: string;
  client: Client;
  mark: string;
  configured?: boolean;
}) {
  const data = useResource(client, pathFor(id), Detail, mark);
  if (data.error !== undefined) return <Problem error={data.error} />;
  if (!data.data) return <Empty loading>Loading sandbox details…</Empty>;
  const { incident } = data.data;
  return (
    <>
      <SandboxResult
        validation={incident.validation}
        proposal={incident.proposal}
        configured={configured}
      />
      <a className="subtle-link" href={"#incidents/" + id}>
        Open incident workflow <ChevronRight size={15} />
      </a>
    </>
  );
}
