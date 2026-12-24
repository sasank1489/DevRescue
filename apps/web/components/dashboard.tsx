"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Activity,
  Blocks,
  ChevronRight,
  CircleDot,
  FlaskConical,
  Gauge,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  RefreshCw,
  Server,
  Settings2,
  ShieldCheck,
  ShieldPlus,
  Sun,
  TriangleAlert,
  X,
} from "lucide-react";
import { apiOrigin, makeClient, type Client } from "../lib/api";
import { Demo, Incidents, Meta, Monitor, Probes, Providers } from "../lib/schema";
import { label, when } from "../lib/presentation";
import { useResource, useSync } from "../lib/sync";
import type { z } from "@devrescue/contracts";
import { Badge, Button, Card, Empty, Modal, Problem } from "./ui";
import { AuditView, IncidentList, IncidentView, SandboxView } from "./incident";
import { DataTable, Gateway, Monitoring, ProbeChart, Simulation } from "./views";

const navigation = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, group: "Operations" },
  { id: "incidents", label: "Incidents", icon: TriangleAlert, group: "Operations" },
  { id: "monitoring", label: "Monitoring", icon: Activity, group: "Operations" },
  { id: "gateway", label: "AI Gateway", icon: Blocks, group: "Operations" },
  { id: "sandbox", label: "Sandbox", icon: FlaskConical, group: "Workspace" },
  { id: "simulation", label: "Simulation Lab", icon: Gauge, group: "Workspace" },
  { id: "audit", label: "Audit History", icon: History, group: "Workspace" },
  { id: "settings", label: "Settings", icon: Settings2, group: "Workspace" },
] as const;
type Section = (typeof navigation)[number]["id"];
type Place = { view: Section; incident?: string };
type Session = {
  token: string;
  client: Client;
  controller: AbortController;
  origin: string;
  meta: z.infer<typeof Meta>;
};
const titles: Record<Section, { title: string; help: string }> = {
  overview: {
    title: "Operations overview",
    help: "Monitor service health, investigate incidents, and verify recovery.",
  },
  incidents: {
    title: "Incidents",
    help: "Review detected faults, supporting evidence, and recovery outcomes.",
  },
  monitoring: {
    title: "Monitoring",
    help: "Inspect recent probes for the local synthetic service.",
  },
  gateway: {
    title: "AI Gateway",
    help: "Inspect routing, local budgets, and recorded provider attempts.",
  },
  sandbox: {
    title: "Sandbox",
    help: "Inspect isolated baseline, candidate, and regression checks by incident.",
  },
  simulation: {
    title: "Simulation Lab",
    help: "Activate a controlled fault on the synthetic demo service.",
  },
  audit: {
    title: "Audit history",
    help: "Read the persisted activity timeline for a selected incident.",
  },
  settings: { title: "Settings", help: "Review local runtime configuration and operator access." },
};

function location(): Place {
  const [name, incident] = window.location.hash.slice(1).split("/");
  const view = navigation.find((item) => item.id === name)?.id ?? "overview";
  return {
    view,
    ...(view === "incidents" &&
    incident &&
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(incident)
      ? { incident }
      : {}),
  };
}
function Status({
  socket,
  signed,
}: {
  socket: "connecting" | "live" | "offline";
  signed: boolean;
}) {
  return (
    <span className="socket-state" data-status={socket} role="status">
      <Radio size={15} aria-hidden />{" "}
      {socket === "live"
        ? "Live updates"
        : signed
          ? socket === "connecting"
            ? "Connecting"
            : "Updates disconnected"
          : "Disconnected"}
    </span>
  );
}
function Shell({
  place,
  children,
  session,
  socket,
  mode,
  onConnect,
  onLogout,
  backendReady,
}: {
  place: Place;
  children: ReactNode;
  session?: Session;
  socket: "connecting" | "live" | "offline";
  mode: "fixture" | "live";
  onConnect: () => void;
  onLogout: () => void;
  backendReady?: boolean;
}) {
  const [light, setLight] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    if (!mobile) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setMobile(false);
      document.querySelector<HTMLButtonElement>(".mobile-toggle")?.focus();
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [mobile]);
  const title = titles[place.view];
  return (
    <div
      className={"shell" + (collapsed ? " collapsed" : "") + (mobile ? " mobile-open" : "")}
      data-theme={light ? "light" : "dark"}
    >
      <a
        href="#main-content"
        className="skip"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to content
      </a>
      <div className="mobile-scrim" onClick={() => setMobile(false)} aria-hidden />
      <aside className="sidebar" id="dash-navigation">
        <a href="#overview" className="brand" onClick={() => setMobile(false)}>
          <span className="brand-icon">
            <ShieldPlus size={20} aria-hidden />
          </span>
          <span className="side-label">
            DevRescue<small>Incident operations</small>
          </span>
        </a>
        <Button
          className="mobile-close"
          intent="ghost"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        >
          <X size={20} />
        </Button>
        <nav aria-label="Dashboard">
          {["Operations", "Workspace"].map((group) => (
            <div className="nav-group" key={group}>
              <p className="side-label">{group}</p>
              {navigation
                .filter((item) => item.group === group)
                .map(({ id, icon: Icon, label }) => (
                  <a
                    href={"#" + id}
                    key={id}
                    aria-label={label}
                    title={collapsed ? label : undefined}
                    aria-current={place.view === id ? "page" : undefined}
                    onClick={() => setMobile(false)}
                  >
                    <Icon size={17} aria-hidden />
                    <span className="side-label">{label}</span>
                  </a>
                ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="environment">
            <Server size={16} aria-hidden />
            <div className="side-label">
              <b>Local workspace</b>
              <small>Synthetic service only</small>
            </div>
          </div>
          <Button
            className="collapse-button"
            intent="ghost"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            <span className="side-label">Collapse sidebar</span>
          </Button>
        </div>
      </aside>
      <div className="surface">
        <header className="topbar">
          <div className="crumb">
            <Button
              intent="ghost"
              className="mobile-toggle"
              aria-label="Open navigation"
              aria-expanded={mobile}
              aria-controls="dash-navigation"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={20} />
            </Button>
            <span>Workspace</span>
            <ChevronRight size={14} aria-hidden />
            <b>{navigation.find((item) => item.id === place.view)?.label}</b>
          </div>
          <div className="top-actions">
            {session && (
              <span className="api-state">
                <Badge tone={backendReady ? "good" : "warn"}>
                  {backendReady ? "API connected" : "API unavailable"}
                </Badge>
              </span>
            )}
            <Status socket={socket} signed={!!session} />
            <Badge tone="accent">{mode === "fixture" ? "Fixture mode" : "Live mode"}</Badge>
            <Button
              intent="ghost"
              className="icon-button"
              onClick={() => setLight(!light)}
              aria-label={light ? "Use dark theme" : "Use light theme"}
            >
              {light ? <Moon size={18} /> : <Sun size={18} />}
            </Button>
            {session ? (
              <Button
                className="operator-control"
                intent="ghost"
                onClick={onLogout}
                aria-label="Disconnect operator"
              >
                <LogOut size={17} />
                <span>Disconnect</span>
              </Button>
            ) : (
              <Button
                className="operator-control"
                onClick={onConnect}
                aria-label="Connect operator"
              >
                <KeyRound size={16} />
                <span>Connect</span>
              </Button>
            )}
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="main-content">
          <div className="page-head">
            <div>
              <h1>{place.incident ? "Incident detail" : title.title}</h1>
              <p>{title.help}</p>
            </div>
            {place.view === "overview" && (
              <a className="button button-primary" href="#simulation">
                <FlaskConical size={17} /> Open Simulation Lab
              </a>
            )}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}

export function Dashboard({ apiPort, sameOrigin }: { apiPort?: string; sameOrigin?: boolean }) {
  const [place, setPlace] = useState<Place>({ view: "overview" });
  const [session, setSession] = useState<Session>();
  const sessionRef = useRef<Session | undefined>(undefined);
  const attempt = useRef<AbortController | undefined>(undefined);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"fixture" | "live">("fixture");

  useEffect(() => {
    const changed = () => setPlace(location());
    changed();
    window.addEventListener("hashchange", changed);
    return () => {
      window.removeEventListener("hashchange", changed);
      attempt.current?.abort();
      sessionRef.current?.controller.abort();
    };
  }, []);

  function logout() {
    sessionRef.current?.controller.abort();
    sessionRef.current = undefined;
    setSession(undefined);
    setMode("fixture");
  }
  function cancel() {
    attempt.current?.abort();
    attempt.current = undefined;
    setBusy(false);
    setError(undefined);
    setLogin(false);
  }
  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (attempt.current) return;
    const token = String(new FormData(event.currentTarget).get("token") ?? "");
    event.currentTarget.reset();
    const controller = new AbortController();
    attempt.current = controller;
    setBusy(true);
    setError(undefined);
    try {
      const origin = sameOrigin ? "" : apiOrigin(apiPort);
      const client = makeClient(token, controller.signal, fetch, origin, () => {
        if (sessionRef.current?.controller !== controller) return;
        logout();
        setLogin(true);
      });
      const meta = await client.get("/meta", Meta);
      if (controller.signal.aborted) return;
      const next = { token, client, controller, meta, origin };
      sessionRef.current = next;
      setSession(next);
      setLogin(false);
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      if (attempt.current === controller) {
        attempt.current = undefined;
        setBusy(false);
      }
    }
  }
  const openLogin = () => {
    setError(undefined);
    setLogin(true);
  };
  if (session)
    return (
      <Workspace session={session} place={place} mode={mode} setMode={setMode} onLogout={logout} />
    );

  return (
    <Shell place={place} socket="offline" mode="fixture" onConnect={openLogin} onLogout={logout}>
      <div className="connection-strip">
        <span className="connection-icon">
          <KeyRound size={17} aria-hidden />
        </span>
        <div>
          <strong>Connect to the local API</strong>
          <p>Enter your operator token to view persisted data and run simulations.</p>
        </div>
        <Button onClick={openLogin}>
          Connect operator <ChevronRight size={15} />
        </Button>
      </div>
      {place.view === "overview" && <Overview />}
      {login && (
        <Modal title="Connect operator" onClose={cancel}>
          <form onSubmit={(event) => void connect(event)} className="stack">
            <p className="muted">
              Use the operator token from your local DevRescue configuration. Reloading or
              disconnecting clears this session.
            </p>
            <label className="field">
              Operator token
              <input
                type="password"
                name="token"
                autoComplete="off"
                minLength={24}
                maxLength={128}
                pattern={"[A-Za-z0-9_\\-]+"}
                required
                autoFocus
                spellCheck={false}
              />
            </label>
            {error !== undefined && <Problem error={error} />}
            <div className="dialog-actions">
              <Button onClick={cancel}>Cancel</Button>
              <Button intent="primary" type="submit" disabled={busy}>
                {busy ? "Connecting…" : "Connect"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </Shell>
  );
}

function Workspace({
  session,
  place,
  mode,
  setMode,
  onLogout,
}: {
  session: Session;
  place: Place;
  mode: "fixture" | "live";
  setMode: (mode: "fixture" | "live") => void;
  onLogout: () => void;
}) {
  const { client } = session;
  const sync = useSync(session.token, session.origin);
  const marks = sync.marks;
  const demoMark = [marks.all, marks.listing, marks.monitor].join("/");
  const listing = [marks.all, marks.listing].join("/");
  const incident = [marks.all, marks.incident].join("/");
  const monitor = [marks.all, marks.monitor].join("/");
  const provider = [marks.all, marks.provider].join("/");
  const demo = useResource(client, "/demo", Demo, demoMark);
  const monitoring = useResource(
    client,
    ["overview", "monitoring", "settings"].includes(place.view) ? "/monitoring/status" : undefined,
    Monitor,
    monitor,
  );
  const recent = useResource(
    client,
    ["overview", "simulation", "sandbox", "audit"].includes(place.view)
      ? "/incidents?limit=50"
      : undefined,
    Incidents,
    listing,
  );
  const providers = useResource(client, "/providers/health", Providers, provider);
  const meta = useResource(client, "/meta", Meta, marks.all);
  const capabilities = meta.data ?? session.meta;
  const eligibleLive =
    !!capabilities.liveDiagnosisAllowed &&
    !!providers.data?.items.some((item) => item.mode === "live" && item.eligible && !item.blocked);
  const selectedMode = eligibleLive ? mode : "fixture";

  let content: ReactNode;
  switch (place.view) {
    case "overview":
      content = (
        <Overview
          client={client}
          data={recent.data}
          monitor={monitoring.data}
          demo={demo.data}
          providers={providers.data}
          monitorMark={monitor}
          mode={selectedMode}
        />
      );
      break;
    case "incidents":
      content = place.incident ? (
        <IncidentView
          key={place.incident}
          id={place.incident}
          client={client}
          mark={incident}
          demo={demo.data}
          sandboxConfigured={capabilities.sandboxConfigured}
          mode={selectedMode}
          refresh={sync.refresh}
        />
      ) : (
        <IncidentList client={client} mark={listing} />
      );
      break;
    case "monitoring":
      content = (
        <Monitoring
          client={client}
          mark={monitor}
          monitor={monitoring.data}
          refresh={sync.refresh}
        />
      );
      break;
    case "gateway":
      content = (
        <Gateway
          client={client}
          mark={provider}
          providers={providers.data}
          demo={demo.data}
          mode={selectedMode}
          refresh={sync.refresh}
        />
      );
      break;
    case "sandbox":
      content = (
        <SandboxView
          client={client}
          mark={incident}
          items={recent.data?.items ?? []}
          configured={capabilities.sandboxConfigured}
        />
      );
      break;
    case "simulation":
      content = (
        <Simulation
          client={client}
          demo={demo.data}
          items={recent.data?.items ?? []}
          refresh={sync.refresh}
        />
      );
      break;
    case "audit":
      content = <AuditView client={client} mark={incident} items={recent.data?.items ?? []} />;
      break;
    case "settings":
      content = (
        <Card title="Runtime information" detail="Read-only local service configuration">
          <dl className="facts padded">
            <div>
              <dt>Backend connection</dt>
              <dd>{meta.error ? "Unavailable" : "Authenticated"}</dd>
            </div>
            <div>
              <dt>API version</dt>
              <dd>{capabilities.version}</dd>
            </div>
            <div>
              <dt>Socket connection</dt>
              <dd>{label(sync.connection)}</dd>
            </div>
            <div>
              <dt>Monitoring interval</dt>
              <dd>{monitoring.data ? monitoring.data.intervalMs + " ms" : "—"}</dd>
            </div>
            <div>
              <dt>Probe deadline</dt>
              <dd>{monitoring.data ? monitoring.data.deadlineMs + " ms" : "—"}</dd>
            </div>
            <div>
              <dt>Configuration revision</dt>
              <dd>{demo.data?.configRevision ?? "—"}</dd>
            </div>
            <div>
              <dt>Docker validation</dt>
              <dd>
                {capabilities.sandboxConfigured
                  ? "Image configured; engine checked on start"
                  : "No validation image configured"}
              </dd>
            </div>
            <div>
              <dt>Diagnosis mode</dt>
              <dd>
                <select
                  aria-label="Diagnosis mode"
                  value={selectedMode}
                  onChange={(e) => setMode(e.target.value === "live" ? "live" : "fixture")}
                >
                  <option value="fixture">Fixture</option>
                  <option value="live" disabled={!eligibleLive}>
                    Live
                  </option>
                </select>
              </dd>
            </div>
          </dl>
          <p className="padded muted">
            Configure keys on the backend only. Verify the provider model, account free-tier
            eligibility, budget and billing settings first. Live diagnosis requires separate
            developer approval and an eligible configured route.
          </p>
          <div className="padded">
            <Button onClick={onLogout}>
              <LogOut size={16} /> Disconnect operator
            </Button>
          </div>
        </Card>
      );
  }
  const error = meta.error ?? demo.error ?? monitoring.error ?? recent.error ?? providers.error;
  return (
    <Shell
      place={place}
      session={session}
      socket={sync.connection}
      mode={selectedMode}
      onConnect={() => {}}
      onLogout={onLogout}
      backendReady={!meta.error}
    >
      {sync.connection === "offline" && (
        <div className="warning-strip" role="status">
          <Radio size={16} /> Live updates are disconnected. Data may be stale.{" "}
          <Button onClick={sync.refresh}>
            <RefreshCw size={14} /> Refresh
          </Button>
        </div>
      )}
      {error !== undefined && <Problem error={error} onRefresh={sync.refresh} />}
      {content}
    </Shell>
  );
}

function Overview({
  client,
  data,
  monitor,
  demo,
  providers,
  monitorMark = "",
  mode = "fixture",
}: {
  client?: Client;
  data?: z.infer<typeof Incidents>;
  monitor?: z.infer<typeof Monitor>;
  demo?: z.infer<typeof Demo>;
  providers?: z.infer<typeof Providers>;
  monitorMark?: string;
  mode?: "fixture" | "live";
}) {
  const probe = monitor?.latest;
  const health = probe
    ? probe.payload.outcome === "healthy"
      ? "Healthy"
      : label(probe.payload.outcome)
    : "—";
  const active = data?.items.filter((item) => item.closedAt === null).length;
  const recovered = data?.items.filter((item) => item.state === "RECOVERED").length;
  const available = providers?.items.filter(
    (item) =>
      item.mode === mode &&
      item.eligible &&
      !item.blocked &&
      (!item.openUntil || Date.parse(item.openUntil) <= Date.now()) &&
      (!item.rateLimitedUntil || Date.parse(item.rateLimitedUntil) <= Date.now()),
  ).length;
  const metrics = [
    {
      title: "Service health",
      value: health,
      icon: Activity,
      tone: probe ? (probe.payload.outcome === "healthy" ? "good" : "bad") : "neutral",
      detail: probe ? "Latest persisted probe" : "Awaiting a health sample",
    },
    {
      title: "Active incidents",
      value: active ?? "—",
      icon: TriangleAlert,
      tone: "warn",
      detail: "In the latest 50 incident records",
    },
    {
      title: "Verified recoveries",
      value: recovered ?? "—",
      icon: ShieldCheck,
      tone: "good",
      detail: "In the latest 50 incident records",
    },
    {
      title: "Eligible AI routes",
      value: available ?? "—",
      icon: Blocks,
      tone: "accent",
      detail: mode === "fixture" ? "Fixture mode" : "Live mode",
    },
  ];
  return (
    <div className="overview">
      <div className="metric-grid">
        {metrics.map(({ title, value, icon: Icon, detail, tone }) => (
          <section className="metric card" key={title} aria-label={title}>
            <div className="metric-top">
              <span>{title}</span>
              <span className={"metric-icon badge-" + tone}>
                <Icon size={17} aria-hidden />
              </span>
            </div>
            <strong>{value}</strong>
            <p>{detail}</p>
          </section>
        ))}
      </div>
      <div className="overview-grid">
        <Card title="Probe response time" detail="Recent persisted response times by probe">
          {client ? (
            <OverviewChart client={client} mark={monitorMark} />
          ) : (
            <Empty>Connect to load probe history.</Empty>
          )}
        </Card>
        <Card
          className="target-card"
          title="Local service"
          detail="Synthetic demo target"
          icon={<Server size={16} />}
        >
          <div className="target-health">
            <Badge
              tone={probe ? (probe.payload.outcome === "healthy" ? "good" : "bad") : "neutral"}
            >
              {probe ? health : "Awaiting sample"}
            </Badge>
          </div>
          <dl className="facts compact">
            <div>
              <dt>Monitoring</dt>
              <dd>{monitor ? label(monitor.status) : "—"}</dd>
            </div>
            <div>
              <dt>Configuration revision</dt>
              <dd>{demo?.configRevision ?? "—"}</dd>
            </div>
            <div>
              <dt>Probe interval</dt>
              <dd>{monitor ? monitor.intervalMs / 1000 + " s" : "—"}</dd>
            </div>
            <div>
              <dt>Last probe</dt>
              <dd>{when(probe?.observedAt)}</dd>
            </div>
          </dl>
          <a className="subtle-link" href="#monitoring">
            View monitoring <ChevronRight size={15} />
          </a>
        </Card>
      </div>
      <Card
        title="Recent incidents"
        detail="Latest detected faults and current workflow state"
        action={
          <a className="button button-secondary" href="#incidents">
            All incidents <ChevronRight size={15} />
          </a>
        }
      >
        {data?.items.length ? (
          <DataTable items={data.items.slice(0, 5)} />
        ) : (
          <Empty loading={!!client && !data}>
            {data
              ? "No incidents recorded. Activate a synthetic scenario to begin."
              : client
                ? "Loading incident history…"
                : "Connect to view incident history."}
          </Empty>
        )}
      </Card>
      <footer className="page-footer">
        <CircleDot size={12} aria-hidden /> DevRescue monitors a local synthetic service.
      </footer>
    </div>
  );
}

function OverviewChart({ client, mark }: { client: Client; mark: string }) {
  const probes = useResource(client, "/monitoring/probes?limit=24", Probes, mark);
  if (probes.error) return <Problem error={probes.error} />;
  return probes.data ? (
    <ProbeChart items={probes.data.items} />
  ) : (
    <Empty loading>Loading probe history…</Empty>
  );
}
