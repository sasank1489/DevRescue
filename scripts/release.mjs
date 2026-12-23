import { fork, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile, access } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseEnv } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
process.chdir(root);
const host = "127.0.0.1";

async function initialize() {
  const template = await readFile(".env.example", "utf8");
  const env = template
    .replace(/^OPERATOR_TOKEN=.*$/m, () => "OPERATOR_TOKEN=" + randomBytes(32).toString("hex"))
    .replace(/^DEMO_TOKEN=.*$/m, () => "DEMO_TOKEN=" + randomBytes(32).toString("hex"));
  try {
    await writeFile(".env", env, { flag: "wx", mode: 0o600 });
    console.log("Created .env with distinct local credentials. Read the operator token privately.");
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.log("Existing .env preserved.");
  }
}

async function checkPort(port) {
  const server = createServer();
  try {
    server.listen({ host, port, exclusive: true });
    await once(server, "listening");
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  } catch {
    throw new Error("Loopback port " + port + " is unavailable. Change the matching .env value.");
  }
}

async function run() {
  const entries = ["apps/api/dist/main.js", "apps/demo/dist/main.js", "apps/web/.next/BUILD_ID"];
  try {
    await Promise.all(entries.map((entry) => access(entry)));
  } catch {
    throw new Error("Production build missing. Run npm run build first.");
  }
  const envFile = parseEnv(await readFile(".env", "utf8"));
  const { loadConfig } = await import("../apps/api/dist/config.js");
  const config = loadConfig(envFile);
  const webPort = Number(new URL(config.WEB_ORIGIN).port);
  const ports = [config.API_PORT, config.DEMO_PORT, webPort];
  if (webPort < 1024 || new Set(ports).size !== ports.length)
    throw new Error("Choose three distinct loopback ports of at least 1024 in .env.");
  for (const port of ports) await checkPort(port);

  const requireWeb = createRequire(new URL("../apps/web/package.json", import.meta.url));
  const platform = new Set([
    "PATH",
    "PATHEXT",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "TEMP",
    "TMP",
    "TMPDIR",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "PROGRAMFILES",
    "PROGRAMFILES(X86)",
    "SYSTEMDRIVE",
    "PROGRAMDATA",
  ]);
  const systemEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => platform.has(key.toUpperCase())),
  );
  const children = [];
  let stopping = false;
  const cancelled = new AbortController();

  function watch(child, role) {
    const state = {
      child,
      closed: new Promise((resolve) => child.once("close", resolve)),
    };
    children.push(state);
    child.once("error", () => fail(role + " could not start."));
    child.once("exit", () => {
      if (!stopping) fail(role + " exited unexpectedly.");
    });
    return child;
  }

  function fail(message) {
    if (stopping) return;
    console.error(message);
    void stop(1);
  }

  async function stop(code = 0) {
    if (stopping) return;
    stopping = true;
    cancelled.abort();
    process.exitCode = code;
    await Promise.all(
      children.map(async ({ child, closed }) => {
        if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
        if (child.connected) child.send("shutdown", () => {});
        else child.kill();
        const exited = await Promise.race([
          closed.then(() => true),
          delay(20_000, false, { ref: false }),
        ]);
        if (!exited) {
          process.exitCode = 1;
          child.kill();
          await closed;
        }
      }),
    );
    if (process.connected) process.disconnect();
  }

  process.once("SIGINT", () => void stop());
  process.once("SIGTERM", () => void stop());
  if (process.connected) {
    process.once("disconnect", () => void stop());
    process.on("message", (message) => {
      if (message === "shutdown") void stop();
    });
  }

  async function startService(entry, role, env) {
    const child = watch(fork(entry, [], { env, execArgv: ["--max-old-space-size=128"] }), role);
    const [message] = await once(child, "message", {
      signal: AbortSignal.any([cancelled.signal, AbortSignal.timeout(25_000)]),
    });
    if (message !== "ready") throw new Error("Unexpected readiness message from " + role);
  }

  try {
    await startService(entries[0], "API", { ...systemEnv, ...envFile, NODE_ENV: "production" });
    await startService(entries[1], "Demo", {
      ...systemEnv,
      API_PORT: String(config.API_PORT),
      DEMO_PORT: String(config.DEMO_PORT),
      DEMO_HOST: config.DEMO_HOST,
      DEMO_TOKEN: config.DEMO_TOKEN,
      LOG_LEVEL: config.LOG_LEVEL,
      NODE_ENV: "production",
    });
    watch(
      spawn(
        process.execPath,
        [
          "--max-old-space-size=256",
          requireWeb.resolve("next/dist/bin/next"),
          "start",
          "--hostname",
          host,
          "--port",
          String(webPort),
        ],
        {
          cwd: "apps/web",
          env: {
            ...systemEnv,
            NEXT_TELEMETRY_DISABLED: "1",
            DEVRESCUE_WEB_API_PORT: String(config.API_PORT),
          },
          stdio: "inherit",
          windowsHide: true,
        },
      ),
      "Dashboard",
    );
    const deadline = AbortSignal.any([cancelled.signal, AbortSignal.timeout(25_000)]);
    while (!deadline.aborted) {
      try {
        const response = await fetch(config.WEB_ORIGIN, {
          signal: AbortSignal.any([deadline, AbortSignal.timeout(1400)]),
          redirect: "error",
        });
        await response.body?.cancel();
        if (response.ok) {
          console.log("DevRescue is ready at " + config.WEB_ORIGIN + ". Press Ctrl+C to stop.");
          if (process.connected) process.send("ready");
          return;
        }
      } catch {
        // The production listener may still be starting.
      }
      await delay(200, undefined, { signal: deadline });
    }
    if (!stopping) fail("Dashboard did not become ready.");
  } catch {
    if (!stopping) fail("Release startup failed. Check the service output, ports and build.");
  }
}

try {
  if (process.argv[2] === "--init") await initialize();
  else if (process.argv.length === 2) await run();
  else throw new Error("Use npm run init:release or npm run start:release.");
} catch (error) {
  console.error(
    error.code === "ENOENT" ? "Missing .env. Run npm run init:release." : error.message,
  );
  process.exitCode = 1;
}
