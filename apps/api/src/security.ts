import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

export function matchesToken(received: unknown, expected: string) {
  if (typeof received !== "string" || received.length !== expected.length) return false;
  const candidate = Buffer.from(received);
  const target = Buffer.from(expected);
  return candidate.length === target.length && timingSafeEqual(candidate, target);
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function authorize(
  token: string,
  surface: "operator" | "internal",
  origin: string,
): RequestHandler {
  return (req, _res, next) => {
    const received = req.get("origin");
    if (
      (surface === "internal" && received !== undefined) ||
      (surface === "operator" &&
        (received !== undefined || !["GET", "HEAD"].includes(req.method)) &&
        received !== origin)
    ) {
      return next(new HttpError(403, "FORBIDDEN", "Origin is not allowed"));
    }
    if (!matchesToken(req.get("authorization"), "Bearer " + token))
      return next(new HttpError(401, "UNAUTHENTICATED", "Authentication required"));
    next();
  };
}

export function redact(message: string, secrets: readonly string[]) {
  let safe = message;
  for (const secret of secrets) if (secret) safe = safe.replaceAll(secret, "[REDACTED]");
  return safe
    .replace(
      /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
      "[REDACTED]",
    )
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(
      /\b(?:AIza[A-Za-z0-9_-]{30,}|gsk_[A-Za-z0-9]{20,}|sk-or-v1-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
      "[REDACTED]",
    )
    .slice(0, 1024);
}
