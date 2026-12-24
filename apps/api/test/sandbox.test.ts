import { randomUUID } from "node:crypto";
import { DEMO_ID, ValidationManifest } from "@devrescue/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  createArgs,
  digest,
  DockerSandbox,
  OUTPUT_BYTES,
  SANDBOX_LIMITS,
} from "../src/recovery/sandbox.js";
import type { DockerCommand } from "../src/recovery/sandbox.js";

const image = "sha256:" + "a".repeat(64),
  container = "b".repeat(64);
const db = "C:/workspace/sandbox-tests.sqlite";
const owner = digest(db.toLowerCase()).slice(0, 16);
const job = ValidationManifest.parse({
  jobId: randomUUID(),
  proposalId: randomUUID(),
  serviceId: DEMO_ID,
  epoch: 0,
  revision: 1,
  fault: "request_timeout",
  scenario: "SCN-01",
  before: { requestTimeoutMs: 100, readinessMode: "accepting" },
  after: { requestTimeoutMs: 750, readinessMode: "accepting" },
  candidateDigest: "c".repeat(64),
  image,
  checkVersion: "checks-v1",
  fixtureVersion: "demo-v1",
});
const okay = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const failure = (stderr = "unknown") => ({ code: 1, stdout: "", stderr });
function harness(
  opts: {
    foreign?: boolean;
    cleanupFailed?: boolean;
    privileged?: boolean;
    large?: boolean;
    wait?: boolean;
    exit?: number;
    remote?: boolean;
    extraDevice?: boolean;
  } = {},
) {
  let exists = false,
    exited = false;
  const commands: string[][] = [];
  const command: DockerCommand = async (args, signal, input) => {
    commands.push(args);
    if (args[0] === "version") return okay(opts.remote ? "windows" : "linux");
    if (args[0] === "context")
      return okay(
        opts.remote ? "tcp://127.0.0.1:2375" : "npipe:////./pipe/dockerDesktopLinuxEngine",
      );
    if (args[1] === "create") {
      exists = true;
      return okay(container + "\n");
    }
    if (args[1] === "inspect") {
      if (!exists) return failure("Error: No such container: " + args.at(-1));
      return okay(
        JSON.stringify({
          Id: container,
          Image: image,
          State: { Status: exited ? "exited" : "created", ExitCode: opts.exit ?? 0 },
          Mounts: [],
          Config: {
            Labels: {
              "devrescue.installation": opts.foreign ? "different" : owner,
              "devrescue.validation": job.jobId,
              "devrescue.sandbox": "checks-v1",
            },
            User: "65532:65532",
            OpenStdin: true,
            Tty: false,
            Entrypoint: ["/usr/local/bin/node"],
            Cmd: ["/opt/devrescue/runner.mjs"],
            Healthcheck: { Test: ["NONE"] },
            Env: ["PATH=/usr/local/bin"],
          },
          HostConfig: {
            NetworkMode: "none",
            IpcMode: "none",
            CgroupnsMode: "private",
            RestartPolicy: { Name: "no" },
            DeviceRequests: opts.extraDevice ? [{}] : [],
            ReadonlyRootfs: true,
            Privileged: opts.privileged ?? false,
            PublishAllPorts: false,
            CapDrop: ["ALL"],
            SecurityOpt: ["no-new-privileges"],
            Memory: SANDBOX_LIMITS.memoryBytes,
            MemorySwap: SANDBOX_LIMITS.memoryBytes,
            NanoCpus: SANDBOX_LIMITS.nanoCpus,
            PidsLimit: SANDBOX_LIMITS.pids,
            LogConfig: { Type: "none" },
          },
        }),
      );
    }
    if (args[1] === "start") {
      if (opts.wait) {
        if (signal.aborted) throw signal.reason;
        await new Promise<void>((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
        );
      }
      exited = true;
      if (opts.exit) return { code: opts.exit, stdout: "", stderr: "synthetic runner failure" };
      if (opts.large) return okay("a".repeat(OUTPUT_BYTES + 1));
      return okay(
        JSON.stringify({
          jobId: job.jobId,
          manifestDigest: digest(input!),
          baseline: { code: "REQUEST_TIMEOUT", elapsedMs: 100 },
          candidate: { code: "OK", elapsedMs: 400 },
          regression: { code: "OK", elapsedMs: 0 },
        }),
      );
    }
    if (args[1] === "rm") {
      expect(args).toEqual(["container", "rm", "--force", container]);
      if (opts.cleanupFailed) return failure();
      exists = false;
      return okay();
    }
    throw new Error("Unexpected Docker command");
  };
  return { commands, command };
}
describe("Docker adapter with a mocked CLI transport", () => {
  it("refuses an unexpected device request before execution", async () => {
    const mock = harness({ extraDevice: true });
    const result = await new DockerSandbox(image, db, mock.command).run(
      job,
      new AbortController().signal,
    );
    expect(result).toMatchObject({ status: "isolation_rejected", cleanup: "clean" });
    expect(mock.commands.some((args) => args[1] === "start")).toBe(false);
  });
  it("uses fixed arguments, enforces effective isolation and verifies owned cleanup", async () => {
    const args = createArgs(owner, job);
    for (const flag of [
      "--pull",
      "never",
      "--network",
      "none",
      "--read-only",
      "65532:65532",
      "512m",
      "--memory-swap",
      "--pids-limit",
      "64",
      "--cpus",
      "1",
      "--cap-drop",
      "ALL",
      "no-new-privileges",
      "--log-driver",
    ])
      expect(args).toContain(flag);
    expect(args).not.toContain("--privileged");
    expect(args).not.toContain("--mount");
    expect(args).not.toContain("--env");
    const mock = harness();
    const result = await new DockerSandbox(image, db, mock.command).run(
      job,
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      status: "complete",
      cleanup: "clean",
      exitCode: 0,
      limits: SANDBOX_LIMITS,
    });
    expect(mock.commands.filter((args) => args[1] === "start")).toHaveLength(1);
    expect(mock.commands.some((args) => args[1] === "rm")).toBe(true);
  });
  it("never starts a privileged container and never removes an unowned container", async () => {
    const privileged = harness({ privileged: true });
    expect(
      await new DockerSandbox(image, db, privileged.command).run(job, new AbortController().signal),
    ).toMatchObject({ status: "isolation_rejected", cleanup: "clean" });
    expect(privileged.commands.some((args) => args[1] === "start")).toBe(false);
    const foreign = harness({ foreign: true });
    expect(
      await new DockerSandbox(image, db, foreign.command).run(job, new AbortController().signal),
    ).toMatchObject({ cleanup: "unresolved" });
    expect(foreign.commands.some((args) => args[1] === "rm" || args[1] === "start")).toBe(false);
  });
  it("fails closed for remote contexts and nonzero exits", async () => {
    const remote = harness({ remote: true });
    expect(
      await new DockerSandbox(image, db, remote.command).run(job, new AbortController().signal),
    ).toMatchObject({ status: "unavailable" });
    expect(remote.commands).toHaveLength(1);
    const bad = harness({ exit: 9 });
    expect(
      await new DockerSandbox(image, db, bad.command).run(job, new AbortController().signal),
    ).toMatchObject({ status: "failed", exitCode: 9, cleanup: "clean" });
  });
  it("disqualifies oversized output and fences an unsuccessful cleanup", async () => {
    const large = harness({ large: true, cleanupFailed: true });
    expect(
      await new DockerSandbox(image, db, large.command).run(job, new AbortController().signal),
    ).toMatchObject({ status: "invalid_output", cleanup: "unresolved" });
  });
  it("cancels the active command and attempts cleanup after cancellation or timeout", async () => {
    const cancelled = harness({ wait: true });
    const stop = new AbortController();
    const wrapped: DockerCommand = vi.fn(async (args, signal, input) => {
      if (args[1] === "start") queueMicrotask(() => stop.abort());
      return cancelled.command(args, signal, input);
    });
    expect(await new DockerSandbox(image, db, wrapped).run(job, stop.signal)).toMatchObject({
      status: "cancelled",
      cleanup: "clean",
    });
    const timeout = harness({ wait: true });
    expect(
      await new DockerSandbox(image, db, timeout.command, 20).run(
        job,
        new AbortController().signal,
      ),
    ).toMatchObject({ status: "timeout", cleanup: "clean" });
  });
  it("keeps the durable slot fenced when the daemon-side create is uncertain", async () => {
    const mock = harness();
    const stop = new AbortController();
    const command: DockerCommand = async (args, signal, input) => {
      if (args[1] === "create") {
        stop.abort();
        throw new Error("Lost create acknowledgement");
      }
      return mock.command(args, signal, input);
    };
    expect(await new DockerSandbox(image, db, command).run(job, stop.signal)).toMatchObject({
      status: "cancelled",
      cleanup: "unresolved",
    });
    expect(mock.commands.some((args) => args[1] === "inspect")).toBe(true);
  });
});
