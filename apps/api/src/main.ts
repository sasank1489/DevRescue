import { createServer } from "node:http";
import { once } from "node:events";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/database.js";
import type { Database } from "./db/database.js";
import { attachSocket } from "./socket.js";

async function main() {
  const config = loadConfig();
  let database: Database | undefined;
  let stopping = false;
  const server = createServer(
    { requestTimeout: 5000, headersTimeout: 4000, keepAliveTimeout: 2500 },
    createApp(config, () => (stopping ? undefined : database)),
  );
  server.setTimeout(5000, (socket) => socket.destroy());
  const io = attachSocket(server, config, () => !stopping && database !== undefined);
  server.listen(config.API_PORT, config.API_HOST);
  try {
    await once(server, "listening");
    database = await openDatabase(config.DATABASE_PATH);
  } catch {
    await io.close();
    throw new Error(
      "API startup failed. Check listener availability, database path and migration state.",
    );
  }
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    server.closeIdleConnections();
    await io.close();
    database?.close();
    if (process.connected) process.disconnect();
  };
  if (process.argv.includes("--migrate-only")) {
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
