import { fork } from "node:child_process";
const children = [];
let stopping = false;
function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) if (child.connected) child.send("shutdown");
}
function start(entry, next) {
  const child = fork(entry, [], { execArgv: ["--env-file-if-exists=.env"] });
  children.push(child);
  child.on("error", () => shutdown(1));
  child.on("exit", (code) => shutdown(code ?? 1));
  if (next)
    child.on("message", (message) => {
      if (message === "ready" && !stopping) next();
    });
}
process.once("SIGINT", () => shutdown());
process.once("SIGTERM", () => shutdown());
start("apps/api/dist/main.js", () => start("apps/demo/dist/main.js"));
