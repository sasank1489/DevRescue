"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  ChevronRight,
  Clock3,
  FlaskConical,
  Play,
  RotateCcw,
  Timer,
  TriangleAlert,
} from "lucide-react";
import type { z } from "@devrescue/contracts";
import { type Client, pagePath } from "../lib/api";
import { useAction, usePage } from "../lib/actions";
import { label, stateTone, when } from "../lib/presentation";
import {
  Demo,
  FixtureCheck,
  type FixtureScript,
  type Incident,
  type Monitor,
  type Probe,
  Probes,
  type Providers,
  Usage,
} from "../lib/schema";
import { useResource } from "../lib/sync";
import { Badge, Button, Card, Empty, Modal, Pager, Problem } from "./ui";

const Chart = dynamic(() => import("./chart"), {
  loading: () => <Empty loading>Loading response-time chart…</Empty>,
  ssr: false,
});
export function ProbeChart({ items }: { items: Probe[] }) {
  return items.length ? <Chart items={items} /> : <Empty>No probe history is available yet.</Empty>;
}

export function DataTable({ items }: { items: Incident[] }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="Incident records">
      <table>
        <thead>
          <tr>
            <th>Incident</th>
            <th>Lifecycle state</th>
            <th>Evidence</th>
            <th>Detected</th>
            <th>Latest activity</th>
            <th>Revision</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <a className="incident-link" href={"#incidents/" + item.id}>
                  INC-{item.id.slice(0, 8).toUpperCase()} <ChevronRight size={14} />
                </a>
                <small>Local synthetic service</small>
              </td>
              <td>
                <Badge tone={stateTone(item.state)}>{label(item.state)}</Badge>
              </td>
              <td>
                {item.evidenceSummary
                  ?.map((entry) => entry.count + " " + entry.kind + (entry.count === 1 ? "" : "s"))
                  .join(" · ") || "—"}
              </td>
              <td>{when(item.openedAt)}</td>
              <td>{when(item.latestActivityAt)}</td>
              <td>{item.detectedRevision ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Monitoring({
  client,
  mark,
  monitor,
  refresh,
}: {
  client: Client;
  mark: string;
  monitor?: z.infer<typeof Monitor>;
  refresh: () => void;
}) {
  const page = usePage<string>();
  const history = useResource(
    client,
    pagePath("/monitoring/probes", "cursor", page.current, 24),
    Probes,
    mark,
  );
  const latest = monitor?.latest;
  return (
    <div className="stack">
      <Card title="Current monitor" detail="Outcomes come from the latest persisted probe">
        <dl className="facts padded">
          <div>
            <dt>Monitoring status</dt>
            <dd>{monitor ? label(monitor.status) : "—"}</dd>
          </div>
          <div>
            <dt>Configuration revision</dt>
            <dd>{latest?.revision ?? "—"}</dd>
          </div>
          <div>
            <dt>Consecutive qualifying failures</dt>
            <dd>{latest?.payload.failures ?? "—"}</dd>
          </div>
          <div>
            <dt>Consecutive healthy samples</dt>
            <dd>{latest?.payload.successes ?? "—"}</dd>
          </div>
        </dl>
        {latest && (
          <div className="leg-list padded">
            {latest.payload.legs.map((leg) => (
              <div key={leg.leg}>
                <span>{leg.leg === "ready" ? "Readiness" : label(leg.leg)}</span>
                <Badge tone={leg.outcome === "healthy" ? "good" : "bad"}>
                  {label(leg.code ?? leg.outcome)}
                </Badge>
                <small>{leg.elapsedMs} ms</small>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Probe response time" detail="Request and readiness, measured in milliseconds">
        {history.error !== undefined ? (
          <Problem error={history.error} onRefresh={refresh} />
        ) : history.data ? (
          <ProbeChart items={history.data.items} />
        ) : (
          <Empty loading>Loading samples…</Empty>
        )}
      </Card>
      <Card title="Probe history" action={<Button onClick={refresh}>Refresh</Button>}>
        {history.data?.items.length ? (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Probe history">
            <table>
              <thead>
                <tr>
                  <th>Observed</th>
                  <th>Outcome</th>
                  <th>Request</th>
                  <th>Readiness</th>
                  <th>Regression</th>
                  <th>Revision</th>
                </tr>
              </thead>
              <tbody>
                {history.data.items.map((probe) => (
                  <tr key={probe.id}>
                    <td>{when(probe.observedAt)}</td>
                    <td>
                      <Badge tone={probe.payload.outcome === "healthy" ? "good" : "bad"}>
                        {label(probe.payload.outcome)}
                      </Badge>
                    </td>
                    {(["request", "ready", "regression"] as const).map((name) => {
                      const data = probe.payload.legs.find((leg) => leg.leg === name);
                      return (
                        <td key={name}>
                          {data
                            ? label(data.code ?? data.outcome) + " · " + data.elapsedMs + " ms"
                            : "—"}
                        </td>
                      );
                    })}
                    <td>{probe.revision}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty loading={history.loading}>
            {history.loading ? "Loading probe history…" : "No probe history on this page."}
          </Empty>
        )}
        <Pager previous={page.previous} next={page.next(history.data?.nextCursor)} />
      </Card>
      <p className="muted">
        Correlated structured logs are available under <a href="#incidents">incident evidence</a>.
      </p>
    </div>
  );
}

const providerLabels: Record<string, string> = {
  gemini: "Gemini",
  groq: "Groq",
  openrouter: "OpenRouter",
  "fixture-a": "Fixture A",
  "fixture-b": "Fixture B",
  retired: "Retired route",
};
export function Gateway({
  client,
  mark,
  demo,
  providers,
  mode,
  refresh,
}: {
  client: Client;
  mark: string;
  demo?: Demo;
  providers?: z.infer<typeof Providers>;
  mode: "fixture" | "live";
  refresh: () => void;
}) {
  const usage = useResource(client, "/providers/usage?limit=30", Usage, mark);
  const [scenario, setScenario] = useState<"normal" | "failover" | "exhausted">("normal");
  const [result, setResult] = useState<z.infer<typeof FixtureCheck>>();
  const action = useAction(refresh);
  const scripts: Record<typeof scenario, z.infer<typeof FixtureScript>> = {
    normal: ["success", "success"],
    failover: ["transient", "success"],
    exhausted: ["transient", "transient"],
  };
  return (
    <div className="stack">
      <Card
        title="Provider routes"
        detail="Public free-tier availability does not establish account-level eligibility"
        action={<Badge tone="accent">{mode === "fixture" ? "Fixture mode" : "Live mode"}</Badge>}
      >
        {!providers ? (
          <Empty loading>Loading provider routes…</Empty>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Provider routes">
            <table>
              <thead>
                <tr>
                  <th>Provider / model</th>
                  <th>Eligibility</th>
                  <th>Circuit</th>
                  <th>Cooldown until</th>
                  <th>Local request limits</th>
                  <th>Last outcome</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(providerLabels)
                  .filter(([name]) => name !== "retired")
                  .map(([name, title]) => {
                    const route = providers.items.find((item) => item.provider === name);
                    const blocked = route?.blocked === true;
                    const cooldown =
                      route?.rateLimitedUntil && route.openUntil
                        ? route.rateLimitedUntil > route.openUntil
                          ? route.rateLimitedUntil
                          : route.openUntil
                        : (route?.rateLimitedUntil ?? route?.openUntil);
                    return (
                      <tr key={name}>
                        <td>
                          <b>{title}</b>
                          <small>{route?.model ?? "No route configured"}</small>
                        </td>
                        <td>
                          <Badge tone={blocked ? "bad" : route?.eligible ? "good" : "neutral"}>
                            {blocked
                              ? "Blocked"
                              : route?.eligible
                                ? "Enabled · eligible"
                                : "Disabled or ineligible"}
                          </Badge>
                        </td>
                        <td>{route ? label(route.circuit) : "—"}</td>
                        <td>{when(cooldown)}</td>
                        <td>
                          {route?.budget ? (
                            <>
                              <span>
                                {route.budget.requestsPerMinute}/min · {route.budget.requestsPerDay}
                                /day
                              </span>
                              <small>
                                Input {route.budget.inputTokensPerDay}/day · output{" "}
                                {route.budget.outputTokensPerDay}/day
                              </small>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{route?.lastOutcome ? label(route.lastOutcome) : "—"}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card
        title="Fixture gateway check"
        detail="Run a deterministic local routing check without calling external providers"
      >
        <div className="padded stack">
          <div className="control-row">
            <label className="field">
              Routing scenario
              <select
                value={scenario}
                onChange={(event) => setScenario(event.target.value as typeof scenario)}
              >
                <option value="normal">Successful response</option>
                <option value="failover">Fail over to another fixture</option>
                <option value="exhausted">All fixture routes fail</option>
              </select>
            </label>
            <Button
              intent="primary"
              disabled={!demo || action.pending}
              onClick={() => {
                if (!demo) return;
                setResult(undefined);
                void action.run(async () =>
                  setResult(
                    await client.post(
                      "/ai/fixture-check",
                      { epoch: demo.epoch, script: scripts[scenario] },
                      FixtureCheck,
                    ),
                  ),
                );
              }}
            >
              <Play size={16} /> {action.pending ? "Running…" : "Run fixture check"}
            </Button>
          </div>
          {action.error !== undefined && <Problem error={action.error} />}
          {result && (
            <div role="status" className="callout">
              <Badge tone={result.ok ? "good" : "bad"}>
                {result.ok ? "Fixture response accepted" : "AI unavailable"}
              </Badge>
              <p>
                {result.attempts} {result.attempts === 1 ? "attempt" : "attempts"} ·{" "}
                {result.ok
                  ? [
                      providerLabels[result.source.provider] ?? result.source.provider,
                      result.source.model,
                      result.source.cached
                        ? "Cache hit"
                        : result.attempts > 1
                          ? "Failover completed"
                          : "Direct fixture response",
                    ].join(" · ")
                  : result.reasons.map(label).join(", ") || "No eligible fixture routes"}
              </p>
            </div>
          )}
        </div>
      </Card>
      <Card
        title="Recorded request attempts"
        detail="Recent reservations and outcomes reported by the gateway"
      >
        {usage.error !== undefined ? (
          <Problem error={usage.error} onRefresh={refresh} />
        ) : usage.data?.items.length ? (
          <div
            className="table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Recorded provider attempts"
          >
            <table>
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Provider</th>
                  <th>Mode</th>
                  <th>Requests</th>
                  <th>Reserved in / out</th>
                  <th>Reported in / out</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {usage.data.items.map((item, index) => (
                  <tr key={item.provider + item.startedAt + index}>
                    <td>{when(item.startedAt)}</td>
                    <td>{providerLabels[item.provider] ?? item.provider}</td>
                    <td>{item.mode ?? "—"}</td>
                    <td>{item.requests}</td>
                    <td>
                      {item.inputTokens} / {item.outputTokens}
                    </td>
                    <td>
                      {item.reportedInputTokens ?? "—"} / {item.reportedOutputTokens ?? "—"}
                    </td>
                    <td>{label(item.outcome)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty loading={usage.loading}>
            {usage.loading
              ? "Loading request attempts…"
              : "No provider attempts have been recorded."}
          </Empty>
        )}
      </Card>
    </div>
  );
}

const scenarios = [
  {
    id: "SCN-01",
    title: "Request timeout failure",
    icon: Timer,
    detail: "A synthetic dependency takes longer than the configured request budget.",
    outcome: "A verified timeout adjustment can recover the service.",
  },
  {
    id: "SCN-02",
    title: "Invalid readiness configuration",
    icon: TriangleAlert,
    detail: "The process stays running while its readiness probe reports failure.",
    outcome: "A verified readiness change can recover the service.",
  },
  {
    id: "SCN-03",
    title: "Ineffective recovery candidate",
    icon: FlaskConical,
    detail: "The proposed timeout increase is too small to fix the failing request.",
    outcome: "Expect failed validation and blocked approval.",
  },
] as const;
export function Simulation({
  client,
  demo,
  items,
  refresh,
}: {
  client: Client;
  demo?: Demo;
  items: Incident[];
  refresh: () => void;
}) {
  const action = useAction(refresh);
  const [selection, setSelection] = useState<{
    scenario: (typeof scenarios)[number] | null;
    epoch: number;
  }>();
  const [receipt, setReceipt] = useState<Demo>();
  const current = demo && receipt && receipt.epoch > demo.epoch ? receipt : (demo ?? receipt);
  const activateAllowed =
    !!current?.actionsAllowed.includes("activate") && current.scenario === "healthy";
  const active = items.find((item) => item.fixtureEpoch === current?.epoch);
  const reset = selection?.scenario === null;
  const confirmAllowed = Boolean(
    selection &&
    current?.epoch === selection.epoch &&
    (reset ? current.actionsAllowed.includes("reset") : activateAllowed),
  );
  function submit() {
    if (!selection || !confirmAllowed) return;
    const selected = selection.scenario?.id;
    const path = reset ? "/demo/reset" : "/demo/activate";
    const body = reset
      ? { epoch: selection.epoch }
      : { epoch: selection.epoch, scenario: selected };
    setSelection(undefined);
    void action.run(async () => setReceipt(await client.post(path, body, Demo)));
  }
  return (
    <div className="stack">
      <div className="connection-strip">
        <span className="connection-icon">
          <FlaskConical size={18} />
        </span>
        <div>
          <strong>Synthetic environment</strong>
          <p>
            {current
              ? "Fixture " +
                current.scenario +
                " · epoch " +
                current.epoch +
                " · revision " +
                current.configRevision
              : "Waiting for the local fixture status."}
          </p>
        </div>
        <Button
          disabled={!current?.actionsAllowed.includes("reset") || action.pending}
          onClick={() => current && setSelection({ scenario: null, epoch: current.epoch })}
        >
          <RotateCcw size={16} /> Reset fixture
        </Button>
      </div>
      {action.error !== undefined && <Problem error={action.error} onRefresh={refresh} />}
      {current && current.scenario !== "healthy" && (
        <div className="callout" role="status">
          {active ? (
            <a className="button button-secondary" href={"#incidents/" + active.id}>
              Open detected incident <ArrowRight size={16} />
            </a>
          ) : (
            <p>
              <Clock3 size={15} /> Scenario active. Waiting for qualifying probes to open an
              incident.
            </p>
          )}
        </div>
      )}
      <div className="scenario-grid">
        {scenarios.map(({ id, title, detail, outcome, icon: Icon }) => (
          <Card key={id} title={title} detail={id} icon={<Icon size={18} />}>
            <div className="padded scenario-body">
              <p>{detail}</p>
              <p className="muted">{outcome}</p>
              <Button
                intent={current?.scenario === id ? "secondary" : "primary"}
                disabled={!activateAllowed || action.pending}
                onClick={() => {
                  const scenario = scenarios.find((item) => item.id === id);
                  if (scenario && current) setSelection({ scenario, epoch: current.epoch });
                }}
              >
                <Play size={15} /> {current?.scenario === id ? "Active" : "Activate " + id}
              </Button>
            </div>
          </Card>
        ))}
      </div>
      <p className="muted">
        Open the detected incident to request diagnosis, validate a candidate, and make an explicit
        operator decision.
      </p>
      {selection && (
        <Modal
          title={
            reset ? "Reset the synthetic fixture?" : "Activate " + selection.scenario?.id + "?"
          }
          onClose={() => setSelection(undefined)}
        >
          <p className="padded muted">
            {reset
              ? "Reset returns the demo to its healthy fixture and keeps prior incident history."
              : selection.scenario?.detail}
            {" Reviewed fixture epoch: " + selection.epoch + "."}
          </p>
          {!confirmAllowed && (
            <p role="alert">The fixture changed. Review the latest state first.</p>
          )}
          <div className="dialog-actions">
            <Button onClick={() => setSelection(undefined)} autoFocus>
              Cancel
            </Button>
            <Button intent="primary" disabled={!confirmAllowed} onClick={submit}>
              {reset ? "Confirm reset" : "Confirm activation"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
