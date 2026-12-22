import { createHash, randomUUID } from "node:crypto";
import { DiagnosisRequest, GatewayOutput, GatewayRequest } from "@devrescue/contracts";
import type { DiagnosisOutput } from "@devrescue/contracts";
import type { Database } from "../db/database.js";
import { audit } from "../events.js";
import type { Publish } from "../events.js";
import type { Adapter, Failure, FixtureScript, Prepared, ProviderRequest } from "./providers.js";

const minute = 60_000;
const day = 24 * 60 * minute;
const blocked = Number.MAX_SAFE_INTEGER;
type Provenance = {
  mode: GatewayRequest["mode"];
  provider: Adapter["provider"];
  model: string;
  cached: boolean;
};
export type GatewayResult<T> =
  | { ok: true; output: T; source: Provenance; attempts: number; correlationId: string }
  | {
      ok: false;
      code: "AI_UNAVAILABLE";
      mode: GatewayRequest["mode"];
      attempts: number;
      reasons: Failure[];
      correlationId: string;
    };
type Hit = { output: unknown; expiresAt: number };
type WaitResult = Awaited<ReturnType<Prepared["execute"]>>;
const boundedReasons = new Set<Failure>([
  "disabled",
  "ineligible",
  "quota",
  "cooldown",
  "rate_limit",
  "timeout",
  "cancelled",
  "transient",
  "authentication",
  "billing",
  "invalid_response",
  "invalid_request",
  "busy",
]);

function validate(request: GatewayRequest, value: unknown) {
  const result = GatewayOutput.safeParse(value);
  return result.success &&
    result.data.evidenceIds.every((id) => request.evidence.some((item) => item.id === id))
    ? result.data
    : undefined;
}

async function execute(
  prepared: Prepared,
  signal: AbortSignal,
  parent?: AbortSignal,
): Promise<WaitResult> {
  let onAbort: () => void = () => {};
  const cancelled = () => ({
    ok: false as const,
    reason: parent?.aborted ? ("cancelled" as const) : ("timeout" as const),
  });
  if (signal.aborted) return cancelled();
  try {
    return await Promise.race([
      prepared.execute(signal),
      new Promise<WaitResult>((resolve) => {
        onAbort = () => resolve(cancelled());
        signal.addEventListener("abort", onAbort, { once: true });
        if (signal.aborted) onAbort();
      }),
    ]);
  } catch {
    return signal.aborted ? cancelled() : { ok: false, reason: "transient" };
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export class Gateway {
  private readonly memory = new Map<string, Hit>();
  private active = false;
  constructor(
    private readonly db: Database,
    private readonly routes: Adapter[],
    private readonly publish: Publish,
    private readonly clock = Date.now,
    private readonly options = { deadlineMs: 15_000, attemptMs: 6_000, cacheMs: 600_000 },
  ) {}

  health() {
    return this.routes.map((route) => {
      const row = this.state(route);
      const last = this.db.connection
        .prepare(
          "SELECT outcome FROM provider_usage WHERE route_id=? ORDER BY started_at DESC,rowid DESC LIMIT 1",
        )
        .get(route.id);
      return {
        mode: route.mode,
        provider: route.provider,
        model: route.model,
        eligible: route.eligible(this.clock()),
        budget: route.budget,
        circuit: row?.circuit ?? "closed",
        blocked: row?.open_until === blocked,
        openUntil: row?.open_until === blocked ? null : (row?.open_until ?? null),
        rateLimitedUntil: row?.rate_limited_until ?? null,
        lastOutcome: last?.outcome ?? null,
      };
    });
  }

  usage(limit: number) {
    return this.db.connection
      .prepare(
        "SELECT route_id,reserved_requests AS requests,reserved_input_tokens AS inputTokens,reserved_output_tokens AS outputTokens, reported_input_tokens AS reportedInputTokens,reported_output_tokens AS reportedOutputTokens,started_at AS startedAt,outcome FROM provider_usage ORDER BY started_at DESC,rowid DESC LIMIT ?",
      )
      .all(limit)
      .map(({ route_id, startedAt, ...row }) => {
        const route = this.routes.find((item) => item.id === route_id);
        return {
          provider: route?.provider ?? "retired",
          model: route?.model ?? null,
          mode: route?.mode ?? null,
          startedAt: Number(startedAt),
          ...row,
        };
      });
  }

  async run(
    raw: GatewayRequest,
    script: FixtureScript = ["success", "success"],
    parent?: AbortSignal,
  ): Promise<GatewayResult<GatewayOutput>> {
    const request = GatewayRequest.parse(raw);
    return this.dispatch(request, (value) => validate(request, value), script, parent);
  }

  runDiagnosis(
    raw: DiagnosisRequest,
    validate: (value: unknown) => DiagnosisOutput | undefined,
    parent?: AbortSignal,
  ): Promise<GatewayResult<DiagnosisOutput>> {
    return this.dispatch(DiagnosisRequest.parse(raw), validate, ["success", "success"], parent);
  }

  private async dispatch<T>(
    request: ProviderRequest,
    validate: (value: unknown) => T | undefined,
    script: FixtureScript,
    parent?: AbortSignal,
  ): Promise<GatewayResult<T>> {
    const { correlationId, mode } = request;
    if (this.active)
      return {
        ok: false,
        code: "AI_UNAVAILABLE",
        correlationId,
        mode,
        attempts: 0,
        reasons: ["busy"],
      };
    this.active = true;
    const deadline = performance.now() + this.options.deadlineMs;
    const reasons: Failure[] = [];
    let attempts = 0;
    try {
      const routes = this.routes.filter((route) => route.mode === mode);
      const { correlationId: _correlation, ...cacheInput } = request;
      void _correlation;
      const identity = {
        input: cacheInput,
        script: mode === "fixture" ? script : null,
        routes: routes.map((route) => [
          route.id,
          route.model,
          route.verificationTime,
          route.budget,
        ]),
      };
      for (const route of routes) {
        if (parent?.aborted || performance.now() >= deadline - 50) {
          reasons.push(parent?.aborted ? "cancelled" : "timeout");
          break;
        }
        const now = this.clock();
        if (!route.eligible(now)) {
          reasons.push("ineligible");
          continue;
        }
        const key = createHash("sha256")
          .update(JSON.stringify([identity, route.id]))
          .digest("hex");
        if (this.state(route)?.open_until !== blocked) {
          const hit = this.cached(request, route, key, now, validate);
          if (hit) {
            this.note("gateway.cache_hit", mode, correlationId, {
              provider: route.provider,
              model: route.model,
              attempts,
            });
            return {
              ok: true,
              output: hit,
              source: { mode, provider: route.provider, model: route.model, cached: true },
              attempts,
              correlationId,
            };
          }
        }
        if (attempts >= 2) break;
        const prepared = route.prepare(request, script);
        const reservation = this.reserve(
          route,
          prepared,
          now,
          request.schemaVersion === 2 ? correlationId : null,
        );
        if (!reservation.ok) {
          reasons.push(reservation.reason);
          continue;
        }
        attempts++;
        const remaining = Math.max(1, Math.floor(deadline - performance.now() - 50));
        const timer = AbortSignal.timeout(Math.min(this.options.attemptMs, remaining));
        const signal = parent ? AbortSignal.any([parent, timer]) : timer;
        const observed = await execute(prepared, signal, parent);
        const reply = signal.aborted
          ? {
              ok: false as const,
              reason: parent?.aborted ? ("cancelled" as const) : ("timeout" as const),
            }
          : observed;
        const valid = reply.ok ? validate(reply.payload) : undefined;
        const over =
          observed.ok &&
          ((observed.inputTokens ?? 0) > prepared.inputBound ||
            (observed.outputTokens ?? 0) > prepared.outputBound);
        const output = over ? undefined : valid;
        const failure: Failure | undefined = output
          ? undefined
          : over
            ? "ineligible"
            : reply.ok
              ? "invalid_response"
              : reply.reason;
        const resultAt = this.clock();
        const change = this.db.transaction(() => {
          const state = this.state(route);
          const retry = !reply.ok ? reply.retryMs : undefined;
          const keepFailures = failure === "rate_limit" || failure === "cancelled";
          const failures = !failure
            ? 0
            : Number(state?.consecutive_failures ?? 0) + (keepFailures ? 0 : 1);
          const hard =
            failure === "authentication" ||
            failure === "billing" ||
            failure === "invalid_request" ||
            failure === "ineligible";
          const open =
            hard ||
            (failure && !keepFailures && failures >= 2) ||
            (Boolean(failure) && state?.circuit === "half_open");
          this.db.connection
            .prepare(
              "UPDATE provider_health SET circuit=?,consecutive_failures=?,open_until=?,rate_limited_until=?,recovery_probe_lease=NULL,recovery_probe_expires_at=NULL WHERE route_id=?",
            )
            .run(
              open ? "open" : "closed",
              failures,
              hard ? blocked : open ? resultAt + 30_000 : null,
              failure === "rate_limit" ? resultAt + (retry ?? 60_000) : null,
              route.id,
            );
          this.db.connection
            .prepare(
              "UPDATE provider_usage SET outcome=?,finished_at=?,reported_input_tokens=?,reported_output_tokens=? WHERE id=?",
            )
            .run(
              failure ?? "success",
              resultAt,
              observed.ok ? (observed.inputTokens ?? null) : null,
              observed.ok ? (observed.outputTokens ?? null) : null,
              reservation.id,
            );
          if (output) this.store(route, request, key, output, resultAt);
          return audit(this.db, "gateway.attempt", {
            at: resultAt,
            topic: "provider.changed",
            source: mode,
            operationId: correlationId,
            summary: "Gateway attempt recorded",
            details: {
              provider: route.provider,
              model: route.model,
              outcome: failure ?? "success",
              attempt: attempts,
              circuit: open ? "open" : "closed",
            },
          });
        });
        this.publish(change);
        if (output)
          return {
            ok: true,
            output,
            source: { mode, provider: route.provider, model: route.model, cached: false },
            attempts,
            correlationId,
          };
        reasons.push(failure && boundedReasons.has(failure) ? failure : "invalid_response");
        if (failure === "cancelled" || failure === "invalid_request") break;
      }
      if (!reasons.length) reasons.push("disabled");
      this.note("gateway.unavailable", mode, correlationId, { reasons, attempts });
      return { ok: false, code: "AI_UNAVAILABLE", mode, attempts, reasons, correlationId };
    } finally {
      this.active = false;
    }
  }

  private state(route: Adapter) {
    return this.db.connection
      .prepare("SELECT * FROM provider_health WHERE route_id=?")
      .get(route.id);
  }

  private reserve(
    route: Adapter,
    prepared: Prepared,
    now: number,
    analysisId: string | null,
  ): { ok: true; id: string } | { ok: false; reason: Failure } {
    return this.db.transaction(() => {
      this.db.connection
        .prepare(
          "INSERT INTO provider_health (route_id,mode,circuit,consecutive_failures) VALUES (?,?,'closed',0) ON CONFLICT DO NOTHING",
        )
        .run(route.id, route.mode);
      let state = this.state(route)!;
      if (state.open_until === blocked) {
        const last = this.db.connection
          .prepare("SELECT max(finished_at) AS at FROM provider_usage WHERE route_id=?")
          .get(route.id);
        if (route.mode === "fixture" || route.verificationTime <= Number(last?.at ?? 0))
          return { ok: false, reason: "ineligible" };
        this.db.connection
          .prepare(
            "UPDATE provider_health SET circuit='closed',consecutive_failures=0,open_until=NULL WHERE route_id=?",
          )
          .run(route.id);
        state = this.state(route)!;
      }
      if (Number(state.rate_limited_until ?? 0) > now || Number(state.open_until ?? 0) > now)
        return { ok: false, reason: "cooldown" };
      if (state.circuit === "half_open") {
        if (Number(state.recovery_probe_expires_at) > now) return { ok: false, reason: "cooldown" };
        this.db.connection
          .prepare(
            "UPDATE provider_health SET circuit='open',open_until=?,recovery_probe_lease=NULL,recovery_probe_expires_at=NULL WHERE route_id=?",
          )
          .run(now + 30_000, route.id);
        this.db.connection
          .prepare(
            "UPDATE provider_usage SET outcome='interrupted',finished_at=? WHERE route_id=? AND outcome='reserved'",
          )
          .run(now, route.id);
        return { ok: false, reason: "cooldown" };
      }
      if (
        !Number.isSafeInteger(prepared.inputBound) ||
        prepared.inputBound <= 0 ||
        prepared.outputBound > 512 ||
        !Number.isSafeInteger(prepared.outputBound) ||
        prepared.outputBound <= 0
      )
        return { ok: false, reason: "ineligible" };
      const total = this.db.connection.prepare(
        "SELECT coalesce(sum(reserved_requests),0) AS n,coalesce(sum(max(reserved_input_tokens,coalesce(reported_input_tokens,0))),0) AS i,coalesce(sum(max(reserved_output_tokens,coalesce(reported_output_tokens,0))),0) AS o,max(started_at) AS last FROM provider_usage WHERE quota_scope=? AND started_at>=?",
      );
      const min = total.get(route.quotaScope, now - minute)!;
      const daily = total.get(route.quotaScope, now - day)!;
      const b = route.budget;
      if (Number(daily.last ?? 0) > now) return { ok: false, reason: "ineligible" };
      if (
        Number(min.n) + 1 > b.requestsPerMinute ||
        Number(daily.n) + 1 > b.requestsPerDay ||
        Number(min.i) + prepared.inputBound > b.inputTokensPerMinute ||
        Number(daily.i) + prepared.inputBound > b.inputTokensPerDay ||
        Number(min.o) + prepared.outputBound > b.outputTokensPerMinute ||
        Number(daily.o) + prepared.outputBound > b.outputTokensPerDay
      )
        return { ok: false, reason: "quota" };
      const id = randomUUID();
      if (state.circuit === "open")
        this.db.connection
          .prepare(
            "UPDATE provider_health SET circuit='half_open',recovery_probe_lease=?,recovery_probe_expires_at=? WHERE route_id=?",
          )
          .run(id, now + this.options.deadlineMs, route.id);
      this.db.connection
        .prepare(
          "INSERT INTO provider_usage (id,route_id,quota_scope,reserved_requests,reserved_input_tokens,reserved_output_tokens,started_at,outcome,analysis_id) VALUES (?,?,?,1,?,?,?,'reserved',?)",
        )
        .run(
          id,
          route.id,
          route.quotaScope,
          prepared.inputBound,
          prepared.outputBound,
          now,
          analysisId &&
            this.db.connection.prepare("SELECT id FROM analyses WHERE id=?").get(analysisId)
            ? analysisId
            : null,
        );
      this.db.connection
        .prepare("DELETE FROM provider_usage WHERE started_at<? AND outcome<>'reserved'")
        .run(now - 7 * day);
      return { ok: true, id };
    });
  }

  private cached<T>(
    request: ProviderRequest,
    route: Adapter,
    key: string,
    now: number,
    validate: (value: unknown) => T | undefined,
  ) {
    const memory = this.memory.get(key);
    if (memory && memory.expiresAt > now) return validate(memory.output);
    const row = this.db.connection
      .prepare(
        "SELECT response,expires_at FROM analysis_cache WHERE cache_key=? AND mode=? AND route_id=? AND model=? AND expires_at>?",
      )
      .get(key, request.mode, route.id, route.model, now);
    const hit = row ? validate(JSON.parse(String(row.response))) : undefined;
    if (hit && row) this.remember(key, { output: hit, expiresAt: Number(row.expires_at) });
    return hit;
  }

  private store(
    route: Adapter,
    request: ProviderRequest,
    key: string,
    output: unknown,
    at: number,
  ) {
    const json = JSON.stringify(output);
    const expiresAt = at + this.options.cacheMs;
    this.db.connection
      .prepare(
        "INSERT INTO analysis_cache (cache_key,mode,route_id,model,schema_version,config_version,response,expires_at,byte_count) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET response=excluded.response,expires_at=excluded.expires_at,byte_count=excluded.byte_count",
      )
      .run(
        key,
        route.mode,
        route.id,
        route.model,
        request.schemaVersion,
        request.configRevision,
        json,
        expiresAt,
        Buffer.byteLength(json),
      );
    this.db.connection
      .prepare(
        "DELETE FROM analysis_cache WHERE expires_at<=? OR cache_key IN (SELECT cache_key FROM analysis_cache ORDER BY expires_at DESC,cache_key DESC LIMIT -1 OFFSET 128)",
      )
      .run(at);
    // SQLite is authoritative. Populate the memory cache on a subsequent committed read.
  }

  private remember(key: string, hit: Hit) {
    this.memory.delete(key);
    this.memory.set(key, hit);
    if (this.memory.size > 64) this.memory.delete(this.memory.keys().next().value!);
  }

  private note(
    type: string,
    mode: GatewayRequest["mode"],
    correlationId: string,
    details: Record<string, unknown>,
  ) {
    this.publish(
      audit(this.db, type, {
        at: this.clock(),
        topic: "provider.changed",
        source: mode,
        operationId: correlationId,
        summary: type === "gateway.unavailable" ? "AI unavailable" : "Validated gateway cache hit",
        details,
      }),
    );
  }
}
