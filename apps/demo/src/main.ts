import { createServer } from "node:http";
import { createDemoApp, fetchSnapshot, loadDemoConfig, sendProbeLog } from "./app.js";

try {
  const config = loadDemoConfig();
  const server = createServer(
    { requestTimeout: 5000, headersTimeout: 4000 },
    createDemoApp(
      config,
      () => fetchSnapshot(config),
      async (event) => {
        if (process.env.LOG_LEVEL !== "silent" && (!event.ok || process.env.LOG_LEVEL === "info"))
          console.log(JSON.stringify({ event: "demo_probe", ...event }));
        await sendProbeLog(config, event);
      },
    ),
  );
  server.setTimeout(5000, (socket) => socket.destroy());
  server.on("error", () => {
    console.error("Demo listener failed");
    process.exitCode = 1;
    if (process.connected) process.disconnect();
  });
  server.listen(config.DEMO_PORT, config.DEMO_HOST, () => {
    console.log("Demo listening on http://127.0.0.1:" + config.DEMO_PORT);
    if (process.send) process.send("ready");
  });
  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    server.close(() => {
      if (process.connected) process.disconnect();
    });
    server.closeIdleConnections();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  process.on("message", (message) => {
    if (message === "shutdown") shutdown();
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : "Demo startup failed");
  process.exitCode = 1;
  if (process.connected) process.disconnect();
}
