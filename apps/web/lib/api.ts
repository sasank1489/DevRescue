import { apiResponse, ErrorResponse, z } from "@devrescue/contracts";

export function apiOrigin(port = "3001") {
  if (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw new Error("Invalid configured local API port");
  return "http://127.0.0.1:" + Number(port);
}

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const messaging: Record<number, string> = {
  401: "The operator token was rejected. Connect again with the token from your local configuration.",
  403: "The API denied this request. Use the configured loopback dashboard and check operator permissions.",
  404: "This record is no longer available. Return to the incident list.",
  409: "The incident or target changed. Review the refreshed state before acting again.",
  429: "The API is busy. Wait a moment before trying again.",
  503: "A local dependency is unavailable. Check API, demo and sandbox readiness.",
};

async function boundedJson(response: Response) {
  if (!response.headers.get("content-type")?.includes("application/json") || !response.body)
    throw new ApiFailure(
      response.status,
      "INVALID_RESPONSE",
      "The API returned an unexpected response.",
    );
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let result = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024 * 1024) {
        void reader.cancel().catch(() => {});
        throw new ApiFailure(
          response.status,
          "INVALID_RESPONSE",
          "The API response exceeded the dashboard limit.",
        );
      }
      result += decoder.decode(value, { stream: true });
    }
    return JSON.parse(result + decoder.decode()) as unknown;
  } finally {
    reader.releaseLock();
  }
}

export function makeClient(
  token: string,
  session?: AbortSignal,
  transport: typeof fetch = fetch,
  origin = apiOrigin(),
  onUnauthorized?: () => void,
) {
  // Even an overridden address stays inside the designated local API boundary.
  if (origin !== apiOrigin(new URL(origin).port)) throw new Error("Expected a loopback API origin");
  const pending = new Set<string>();
  async function request<T extends z.ZodType>(
    path: string,
    schema: T,
    signal?: AbortSignal,
    mutation?: { body: object; key: string },
  ): Promise<z.infer<T>> {
    if (!/^\/[a-z0-9/-]+(?:\?[A-Za-z0-9_=&%-]+)?$/i.test(path) || path.startsWith("//"))
      throw new Error("Invalid local API path");
    const deadline = AbortSignal.timeout(mutation ? 20_000 : 6_000);
    const requestSignal = AbortSignal.any([
      deadline,
      ...[session, signal].filter((item) => item !== undefined),
    ]);
    try {
      const response = await transport(origin + "/api/v1" + path, {
        method: mutation ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + token,
          ...(mutation
            ? { "Content-Type": "application/json", "Idempotency-Key": mutation.key }
            : {}),
        },
        signal: requestSignal,
        body: mutation ? JSON.stringify(mutation.body) : undefined,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) {
        if (response.status === 401) onUnauthorized?.();
        const error = ErrorResponse.safeParse(await boundedJson(response).catch(() => null));
        const code = error.success ? error.data.error.code : "HTTP_ERROR";
        throw new ApiFailure(
          response.status,
          code,
          code === "LIVE_NOT_APPROVED"
            ? "Live diagnosis requires separate developer approval."
            : (messaging[response.status] ?? "The API could not complete this request."),
        );
      }
      const envelope = apiResponse(z.unknown()).safeParse(
        await boundedJson(response).catch((error: unknown) => {
          if (requestSignal.aborted || error instanceof ApiFailure) throw error;
          return null;
        }),
      );
      const decoded = envelope.success ? schema.safeParse(envelope.data.data) : undefined;
      if (!decoded?.success)
        throw new ApiFailure(
          response.status,
          "INVALID_RESPONSE",
          "The API response did not match the dashboard contract.",
        );
      return decoded.data;
    } catch (error) {
      if (session?.aborted || signal?.aborted) throw error;
      if (error instanceof ApiFailure && !(mutation && error.status >= 200 && error.status < 300))
        throw error;
      if (mutation)
        throw new ApiFailure(
          0,
          "UNKNOWN_OUTCOME",
          "The request outcome is unknown. Check the refreshed incident and audit history before sending another action.",
        );
      if (deadline.aborted)
        throw new ApiFailure(
          0,
          "TIMEOUT",
          "The local API did not respond in time. Refresh to try again.",
        );
      throw new ApiFailure(
        0,
        "OFFLINE",
        "The local API could not be reached. Check that DevRescue is running.",
      );
    }
  }
  return {
    get: <T extends z.ZodType>(path: string, schema: T, signal?: AbortSignal) =>
      request(path, schema, signal),
    async post<T extends z.ZodType>(path: string, body: object, schema: T, key?: string) {
      if (pending.has(path))
        throw new ApiFailure(409, "REQUEST_PENDING", "This action is already being submitted.");
      pending.add(path);
      try {
        return await request(path, schema, undefined, { body, key: key ?? crypto.randomUUID() });
      } finally {
        pending.delete(path);
      }
    },
  };
}
export type Client = ReturnType<typeof makeClient>;
export function pagePath(path: string, name: string, value: string | number | null, limit = 20) {
  return (
    path +
    "?" +
    new URLSearchParams({
      limit: String(limit),
      ...(value == null ? {} : { [name]: String(value) }),
    })
  );
}
