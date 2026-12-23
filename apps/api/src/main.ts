import { createServer } from "node:http";
import { once } from "node:events";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/database.js";
import type { Database } from "./db/database.js";
import { attachSocket } from "./socket.js";
import { startMonitor } from "./monitoring.js";
import type { Publish } from "./events.js";
import { IncidentState } from "@devrescue/contracts";
import { createGateway } from "./phase4-routes.js";
import { Workflow } from "./recovery/workflow.js";
import { DockerSandbox } from "./recovery/sandbox.js";

async function main() {
  const config = loadConfig();
  let database: Database | undefined;
  let workflow: Workflow | undefined;
  let stopping = false;
  const stop = new AbortController();
  const publish: Publish = (change) => {
    if (change.topic !== "incident.changed") {
      io.emit(change.topic, { seq: change.seq, changedAt: change.changedAt });
      return;
    }
    const row = database?.connection
      .prepare("SELECT state,state_version FROM incidents WHERE id=?")
      .get(change.incidentId);
    io.emit("incident.changed", {
      seq: change.seq,
      incidentId: change.incidentId,
      changedAt: change.changedAt,
      state: change.state ?? (row ? IncidentState.parse(row.state) : null),
      version: change.version ?? (row ? Number(row.state_version) : null),
      kind: change.kind,
    });
  };
  const server = createServer(
    { requestTimeout: 5000, headersTimeout: 4000, keepAliveTimeout: 2500 },
    createApp(
      config,
      () => (stopping ? undefined : database),
      publish,
      stop.signal,
      () => workflow,
    ),
  );
  server.setTimeout(17000, (socket) => socket.destroy());
  server.maxConnections = 64;
  const io = attachSocket(server, config, () => !stopping && database !== undefined);
  server.listen(config.API_PORT, config.API_HOST);
  const migrateOnly = process.argv.includes("--migrate-only");
  let opened: Database | undefined;
  try {
    await once(server, "listening");
    opened = await openDatabase(config.DATABASE_PATH);
    if (!migrateOnly) {
      workflow = new Workflow(
        opened,
        createGateway(config, opened, publish),
        new DockerSandbox(config.DEVRESCUE_SANDBOX_IMAGE_ID, config.DATABASE_PATH),
        publish,
        {
          allowLive:
            config.AI_LIVE_ENABLED === "true" && config.AI_DIAGNOSIS_LIVE_APPROVED === "true",
          secrets: [config.OPERATOR_TOKEN, config.DEMO_TOKEN, ...config.providerSecrets],
          maxProbeGap: Math.max(
            config.PROBE_INTERVAL_MS * 2,
            config.PROBE_INTERVAL_MS + config.PROBE_DEADLINE_MS + 250,
          ),
        },
      );
      await workflow.startup();
    }
    database = opened;
  } catch {
    opened?.close();
    await io.close();
    throw new Error(
      "API startup failed. Check listener availability, database path and migration state.",
    );
  }
  const stopMonitor = migrateOnly
    ? undefined
    : startMonitor(config, database, publish, (id) => workflow?.observe(id));
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    stop.abort();
    await stopMonitor?.();
    await workflow?.close();
    server.closeIdleConnections();
    await io.close();
    database?.close();
    if (process.connected) process.disconnect();
  };
  if (migrateOnly) {
    await shutdown();
    console.log("Database initialized.");
    return;
  }
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  process.on("message", (message) => {
    if (message === "shutdown") void shutdown();
  });
  console.log("API listening on http://127.0.0.1:" + config.API_PORT);
  if (process.send) process.send("ready");
}

void main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});
