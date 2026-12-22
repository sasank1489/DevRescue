import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { probeFixture } from "./fixture.mjs";

const stop = setTimeout(() => process.exit(3), 8_000);
try {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.byteLength;
    if (bytes > 8192) throw new Error("manifest budget");
    chunks.push(chunk);
  }
  const input = Buffer.concat(chunks);
  const job = JSON.parse(input.toString("utf8"));
  if (
    job.checkVersion !== "checks-v1" ||
    job.fixtureVersion !== "demo-v1" ||
    !["SCN-01", "SCN-02", "SCN-03"].includes(job.scenario) ||
    !["request_timeout", "readiness"].includes(job.fault) ||
    typeof job.jobId !== "string"
  )
    throw new Error("unsupported check");
  for (const config of [job.before, job.after]) {
    if (
      !Number.isInteger(config.requestTimeoutMs) ||
      config.requestTimeoutMs < 25 ||
      config.requestTimeoutMs > 1250 ||
      !["accepting", "misconfigured"].includes(config.readinessMode)
    )
      throw new Error("invalid fixture config");
  }
  const leg = job.fault === "readiness" ? "ready" : "request";
  const check = async (config, path) => {
    const at = performance.now();
    const code = await probeFixture({ scenario: job.scenario, config }, path);
    return { code, elapsedMs: Math.round(performance.now() - at) };
  };
  const baseline = await check(job.before, leg);
  const candidate = await check(job.after, leg);
  const regression = await check(job.after, "regression");
  console.log(
    JSON.stringify({
      jobId: job.jobId,
      manifestDigest: createHash("sha256").update(input).digest("hex"),
      baseline,
      candidate,
      regression,
    }),
  );
} catch {
  console.error("Validation runner rejected the job");
  process.exitCode = 2;
} finally {
  clearTimeout(stop);
}
