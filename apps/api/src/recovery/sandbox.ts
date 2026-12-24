import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { win32 } from "node:path";
import { LocalImage, ValidationReport } from "@devrescue/contracts";
import type { ValidationManifest } from "@devrescue/contracts";

export const JOB_MS = 60_000;
export const OUTPUT_BYTES = 64 * 1024;
export const SANDBOX_LIMITS = { memoryBytes: 512 * 1024 * 1024, nanoCpus: 1_000_000_000, pids: 64 };
type CommandResult = { code: number; stdout: string; stderr: string };
export type DockerCommand = (
  args: string[],
  signal: AbortSignal,
  input?: string,
) => Promise<CommandResult>;
export type SandboxResult = {
  engine: "docker" | "mock";
  status:
    | "complete"
    | "unavailable"
    | "failed"
    | "timeout"
    | "cancelled"
    | "invalid_output"
    | "isolation_rejected";
  cleanup: "clean" | "unresolved";
  exitCode: number | null;
  report?: unknown;
  limits?: typeof SANDBOX_LIMITS;
};
export interface Sandbox {
  readonly image: string | undefined;
  run(manifest: ValidationManifest, signal: AbortSignal): Promise<SandboxResult>;
  cleanup(id: string): Promise<boolean>;
}
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const idPattern = /^[0-9a-f-]{36}$/i;
const runtimeId = /^[a-f0-9]{64}$/;
const containerName = (owner: string, job: string) => "devrescue-" + owner + "-" + job;
const OWNER = "devrescue.installation";
const JOB = "devrescue.validation";
const LOCAL_ENGINE = "npipe:////./pipe/dockerDesktopLinuxEngine";
const LINUX_ENGINE = "unix:///var/run/docker.sock";

export function createArgs(owner: string, manifest: ValidationManifest) {
  if (!/^[a-f0-9]{16}$/.test(owner) || !idPattern.test(manifest.jobId))
    throw new Error("Invalid job identity");
  return [
    "container",
    "create",
    "--interactive",
    "--pull",
    "never",
    "--name",
    containerName(owner, manifest.jobId),
    "--label",
    OWNER + "=" + owner,
    "--label",
    JOB + "=" + manifest.jobId,
    "--network",
    "none",
    "--ipc",
    "none",
    "--cgroupns",
    "private",
    "--restart",
    "no",
    "--no-healthcheck",
    "--read-only",
    "--user",
    "65532:65532",
    "--memory",
    "512m",
    "--memory-swap",
    "512m",
    "--cpus",
    "1",
    "--pids-limit",
    "64",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--log-driver",
    "none",
    "--entrypoint",
    "/usr/local/bin/node",
    LocalImage.parse(manifest.image),
    "/opt/devrescue/runner.mjs",
  ];
}

export function isolated(container: Inspect, image: string) {
  const h = container.HostConfig,
    c = container.Config;
  return (
    container.Image === image &&
    container.State?.Status === "created" &&
    c?.Labels?.["devrescue.sandbox"] === "checks-v1" &&
    c.User === "65532:65532" &&
    c.OpenStdin === true &&
    !c.Tty &&
    c.Entrypoint?.length === 1 &&
    c.Entrypoint[0] === "/usr/local/bin/node" &&
    c.Cmd?.length === 1 &&
    c.Cmd[0] === "/opt/devrescue/runner.mjs" &&
    c.Healthcheck?.Test?.join(" ") === "NONE" &&
    (c.Env ?? []).every((value) => /^(PATH|NODE_VERSION|YARN_VERSION)=/.test(value)) &&
    !Object.keys(c.Volumes ?? {}).length &&
    !Object.keys(c.ExposedPorts ?? {}).length &&
    h?.NetworkMode === "none" &&
    h.ReadonlyRootfs === true &&
    h.Privileged === false &&
    !h.PublishAllPorts &&
    !Object.keys(h.PortBindings ?? {}).length &&
    !h.Binds?.length &&
    !h.Mounts?.length &&
    !h.VolumesFrom?.length &&
    !container.Mounts?.length &&
    !h.CapAdd?.length &&
    h.CapDrop?.includes("ALL") &&
    h.SecurityOpt?.every(
      (value) => value === "no-new-privileges" || value === "no-new-privileges:true",
    ) &&
    h.SecurityOpt.length > 0 &&
    h.Memory === SANDBOX_LIMITS.memoryBytes &&
    h.MemorySwap === SANDBOX_LIMITS.memoryBytes &&
    h.NanoCpus === SANDBOX_LIMITS.nanoCpus &&
    h.PidsLimit === SANDBOX_LIMITS.pids &&
    h.LogConfig?.Type === "none" &&
    (!h.PidMode || h.PidMode === "private") &&
    h.IpcMode === "none" &&
    h.CgroupnsMode === "private" &&
    h.RestartPolicy?.Name === "no" &&
    !Object.keys(h.Tmpfs ?? {}).length &&
    !h.Devices?.length &&
    !h.DeviceRequests?.length &&
    !h.DeviceCgroupRules?.length
  );
}

type Inspect = {
  Id: string;
  Image?: string;
  Config?: {
    Labels?: Record<string, string>;
    User?: string;
    OpenStdin?: boolean;
    Tty?: boolean;
    Entrypoint?: string[];
    Cmd?: string[];
    Healthcheck?: { Test?: string[] };
    Env?: string[];
    Volumes?: unknown;
    ExposedPorts?: unknown;
  };
  State?: { Status?: string; ExitCode?: number };
  HostConfig?: {
    NetworkMode?: string;
    ReadonlyRootfs?: boolean;
    Privileged?: boolean;
    PublishAllPorts?: boolean;
    PortBindings?: unknown[];
    Binds?: unknown[];
    Mounts?: unknown[];
    VolumesFrom?: unknown[];
    CapAdd?: string[];
    CapDrop?: string[];
    SecurityOpt?: string[];
    Memory?: number;
    MemorySwap?: number;
    NanoCpus?: number;
    PidsLimit?: number;
    LogConfig?: { Type?: string };
    PidMode?: string;
    IpcMode?: string;
    CgroupnsMode?: string;
    RestartPolicy?: { Name?: string };
    Tmpfs?: unknown;
    Devices?: unknown[];
    DeviceRequests?: unknown[];
    DeviceCgroupRules?: unknown[];
  };
  Mounts?: unknown[];
};

class OutputLimit extends Error {}

export function localDocker(): DockerCommand {
  const linux = process.platform === "linux";
  const programFiles = process.env.ProgramFiles ?? "C:\\Program Files";
  const systemExe = win32.join(programFiles, "Docker", "Docker", "resources", "bin", "docker.exe");
  const localAppData = process.env.LOCALAPPDATA;
  const windowsExe =
    !existsSync(systemExe) && localAppData && win32.isAbsolute(localAppData)
      ? win32.join(localAppData, "Programs", "DockerDesktop", "resources", "bin", "docker.exe")
      : systemExe;
  const exe = linux ? "/usr/bin/docker" : windowsExe;
  const engine = linux ? ["--host", LINUX_ENGINE] : ["--context", "desktop-linux"];
  const env: NodeJS.ProcessEnv = {};
  for (const name of ["SystemRoot", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP"])
    if (process.env[name]) env[name] = process.env[name];
  return (args, signal, input) =>
    new Promise<CommandResult>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const child = spawn(exe, [...engine, ...args], {
        env,
        shell: false,
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      });
      let size = 0;
      const stdout: Buffer[] = [],
        stderr: Buffer[] = [];
      let fault: unknown;
      const abort = () => {
        fault = signal.reason;
        child.kill();
      };
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      const capture = (target: Buffer[]) => (chunk: Buffer) => {
        if (fault) return;
        size += chunk.byteLength;
        if (size > OUTPUT_BYTES) {
          fault = new OutputLimit();
          child.kill();
          return;
        }
        target.push(chunk);
      };
      child.stdout.on("data", capture(stdout));
      child.stderr.on("data", capture(stderr));
      child.on("error", (error) => {
        fault = error;
      });
      child.stdin.on("error", () => {});
      child.on("close", (code) => {
        signal.removeEventListener("abort", abort);
        if (fault) reject(fault);
        else
          resolve({
            code: code ?? -1,
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
          });
      });
      child.stdin.end(input);
    });
}

export class DockerSandbox implements Sandbox {
  readonly image: string | undefined;
  private readonly owner: string;
  constructor(
    image: string | undefined,
    databasePath: string,
    private readonly command: DockerCommand = localDocker(),
    private readonly jobMs = JOB_MS,
  ) {
    this.image = image === undefined ? undefined : LocalImage.parse(image);
    this.owner = digest(databasePath.toLowerCase()).slice(0, 16);
  }

  async run(manifest: ValidationManifest, parent: AbortSignal): Promise<SandboxResult> {
    const timeout = AbortSignal.timeout(this.jobMs);
    const signal = AbortSignal.any([timeout, parent]);
    let possibleContainer = false;
    let createSettled = false;
    const result: SandboxResult = {
      engine: "docker",
      status: "unavailable",
      cleanup: "clean",
      exitCode: null,
    };
    try {
      if (parent.aborted) {
        result.status = "cancelled";
        return result;
      }
      if (!this.image || manifest.image !== this.image || !(await this.isLocal(signal)))
        return result;
      const input = JSON.stringify(manifest);
      if (Buffer.byteLength(input) > 8192) {
        result.status = "invalid_output";
        return result;
      }
      possibleContainer = true;
      const created = await this.command(createArgs(this.owner, manifest), signal);
      createSettled = true;
      result.status = "failed";
      if (created.code !== 0 || !runtimeId.test(created.stdout.trim())) return result;
      const container = await this.inspect(manifest.jobId, signal);
      if (
        !container ||
        container.Id !== created.stdout.trim() ||
        !isolated(container, manifest.image)
      ) {
        result.status = "isolation_rejected";
        return result;
      }
      result.limits = SANDBOX_LIMITS;
      const execution = await this.command(
        ["container", "start", "--attach", "--interactive", container.Id],
        signal,
        input,
      );
      result.exitCode = execution.code;
      if (execution.code !== 0) return result;
      const finished = await this.inspect(manifest.jobId, signal);
      if (
        !finished ||
        finished.Id !== container.Id ||
        finished.State?.Status !== "exited" ||
        finished.State.ExitCode !== 0
      )
        return result;
      result.status = "invalid_output";
      if (Buffer.byteLength(execution.stdout) + Buffer.byteLength(execution.stderr) > OUTPUT_BYTES)
        return result;
      const report = ValidationReport.parse(JSON.parse(execution.stdout));
      if (report.jobId !== manifest.jobId || report.manifestDigest !== digest(input)) return result;
      result.status = "complete";
      result.report = report;
      return result;
    } catch (error) {
      if (parent.aborted) result.status = "cancelled";
      else if (timeout.aborted) result.status = "timeout";
      else if (error instanceof OutputLimit) result.status = "invalid_output";
      return result;
    } finally {
      if (possibleContainer) {
        const removed = await this.cleanupOwned(manifest.jobId);
        // If the CLI dropped during create, a late daemon-side create is still possible.
        if (!removed || !createSettled) result.cleanup = "unresolved";
      }
    }
  }

  cleanup(job: string) {
    if (!this.image || !idPattern.test(job)) return Promise.resolve(false);
    return this.cleanupOwned(job);
  }

  private async isLocal(signal: AbortSignal) {
    if (process.platform === "linux") {
      const version = await this.command(["version", "--format", "{{.Server.Os}}"], signal);
      return version.code === 0 && version.stdout.trim() === "linux";
    }
    const context = await this.command(
      ["context", "inspect", "desktop-linux", "--format", "{{.Endpoints.docker.Host}}"],
      signal,
    );
    return context.code === 0 && context.stdout.trim() === LOCAL_ENGINE;
  }

  private async inspect(job: string, signal: AbortSignal): Promise<Inspect | null> {
    const response = await this.command(
      ["container", "inspect", "--format", "{{json .}}", containerName(this.owner, job)],
      signal,
    );
    if (response.code !== 0) {
      const name = containerName(this.owner, job);
      if (
        response.code === 1 &&
        ["No such container: ", "No such object: "].some((message) =>
          response.stderr.includes(message + name),
        )
      )
        return null;
      throw new Error("Inspection unavailable");
    }
    const value: Inspect = JSON.parse(response.stdout);
    if (
      !runtimeId.test(value.Id) ||
      value.Config?.Labels?.[OWNER] !== this.owner ||
      value.Config.Labels[JOB] !== job
    )
      throw new Error("Container ownership mismatch");
    return value;
  }

  private async cleanupOwned(job: string) {
    try {
      const signal = AbortSignal.timeout(15_000);
      if (!(await this.isLocal(signal))) return false;
      const owned = await this.inspect(job, signal);
      if (!owned) return true;
      const removed = await this.command(["container", "rm", "--force", owned.Id], signal);
      return removed.code === 0 && (await this.inspect(job, signal)) === null;
    } catch {
      return false;
    }
  }
}
