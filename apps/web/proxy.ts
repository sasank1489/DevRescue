import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { apiOrigin } from "./lib/local-origin";

export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (!/^127\.0\.0\.1:[1-9]\d{3,4}$/.test(host))
    return new NextResponse("Dashboard requires a literal loopback address.", {
      status: 403,
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
    });

  const endpoint = apiOrigin(process.env.DEVRESCUE_WEB_API_PORT);
  const socket = endpoint.replace("http:", "ws:");
  const development = process.env.NODE_ENV === "development";
  const nonce = randomBytes(18).toString("base64");
  const policy = [
    "default-src 'none'",
    "script-src 'self' 'nonce-" +
      nonce +
      "' 'strict-dynamic'" +
      (development ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'nonce-" + nonce + "'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' " + endpoint + " " + socket + (development ? " ws://" + host : ""),
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
