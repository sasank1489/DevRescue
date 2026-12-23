import type { IncomingMessage, Server as HttpServer, ServerResponse } from "node:http";
import { Server } from "socket.io";
import type { ServerEvents } from "@devrescue/contracts";
import type { Config } from "./config.js";
import { matchesToken } from "./security.js";

const ENGINE_CLIENT_LIMIT = 24;

export function attachSocket(server: HttpServer, config: Config, ready: () => boolean) {
  const allowed = (req: IncomingMessage) =>
    req.headers.host === "127.0.0.1:" + config.API_PORT && req.headers.origin === config.WEB_ORIGIN;
  const io = new Server<Record<string, never>, ServerEvents>(server, {
    cors: { origin: config.WEB_ORIGIN, methods: ["GET", "POST"] },
    connectTimeout: 5000,
    maxHttpBufferSize: 16 * 1024,
    allowRequest(req, accept) {
      accept(null, allowed(req) && io.engine.clientsCount < ENGINE_CLIENT_LIMIT);
    },
  });
  io.engine.use((req: IncomingMessage, _res: ServerResponse, next: (error?: Error) => void) => {
    if (!allowed(req)) return next(new Error("Socket origin or host is not allowed"));
    next();
  });
  io.use((socket, next) => {
    if (!matchesToken(socket.handshake.auth.token, config.OPERATOR_TOKEN))
      return next(new Error("Authentication required"));
    if (!ready()) return next(new Error("Storage is unavailable"));
    next();
  });
  io.on("connection", (socket) => socket.emit("sync.ready", { protocolVersion: 1 }));
  return io;
}
