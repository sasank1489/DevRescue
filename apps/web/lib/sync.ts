"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import type { ServerEvents, z } from "@devrescue/contracts";
import type { Client } from "./api";
import { ChangeNotice, IncidentNotice } from "./schema";
import { latestOnly } from "./latest";

export type Scope = "monitor" | "incident" | "listing" | "provider";
type Marks = { all: number } & Record<Scope, number>;
const initial: Marks = { all: 0, monitor: 0, incident: 0, listing: 0, provider: 0 };
export function useSync(token: string, origin: string) {
  const [connection, setConnection] = useState<"connecting" | "live" | "offline">("connecting");
  const [marks, setMarks] = useState(initial);
  const refresh = useCallback(() => setMarks((old) => ({ ...old, all: old.all + 1 })), []);

  useEffect(() => {
    const options = {
      autoConnect: false,
      ...(origin ? {} : { transports: ["websocket"] }),
      auth: { token },
      timeout: 5000,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    };
    const socket: Socket<ServerEvents, never> = origin ? io(origin, options) : io(options);
    const lastSeq: Partial<Record<Scope, number>> = {};
    const pending = new Set<Scope>();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let ready = false;
    function flush() {
      debounce = undefined;
      const queued = [...pending];
      pending.clear();
      setMarks((old) => {
        const next = { ...old };
        for (const key of queued) next[key]++;
        return next;
      });
    }
    function invalidation(scope: Scope, seq: number) {
      if (!ready || seq <= (lastSeq[scope] ?? -1)) return;
      lastSeq[scope] = seq;
      pending.add(scope);
      debounce ??= setTimeout(flush, 650);
    }
    const offline = () => {
      ready = false;
      clearTimeout(debounce);
      debounce = undefined;
      pending.clear();
      setConnection("offline");
    };
    socket.on("disconnect", offline);
    socket.on("connect_error", offline);
    socket.on("connect", () => setConnection("connecting"));
    socket.on("sync.ready", (data) => {
      if (ready || data?.protocolVersion !== 1) return;
      ready = true;
      for (const key of Object.keys(lastSeq) as Scope[]) delete lastSeq[key];
      pending.clear();
      clearTimeout(debounce);
      debounce = undefined;
      setConnection("live");
      refresh();
    });
    socket.on("monitoring.changed", (data) => {
      const parsed = ChangeNotice.safeParse(data);
      if (parsed.success) invalidation("monitor", parsed.data.seq);
    });
    socket.on("incident.changed", (data) => {
      const parsed = IncidentNotice.safeParse(data);
      if (parsed.success) {
        invalidation("incident", parsed.data.seq);
        if (parsed.data.kind !== "incident.evidence") invalidation("listing", parsed.data.seq);
      }
    });
    socket.on("provider.changed", (data) => {
      const parsed = ChangeNotice.safeParse(data);
      if (parsed.success) invalidation("provider", parsed.data.seq);
    });
    socket.connect();
    const onFocus = () => {
      if (document.visibilityState !== "hidden") {
        if (!socket.active) socket.connect();
        refresh();
      }
    };
    const onOffline = () => {
      socket.disconnect();
      offline();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onFocus);
    const fallback = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      if (!socket.active) socket.connect();
      refresh();
    }, 20_000);
    return () => {
      clearInterval(fallback);
      clearTimeout(debounce);
      socket.removeAllListeners();
      socket.disconnect();
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [token, origin, refresh]);

  return { connection, marks, refresh };
}

export type Resource<T> = { data?: T; error?: unknown; loading: boolean };
export function useResource<T extends z.ZodType>(
  client: Client,
  path: string | undefined,
  schema: T,
  mark: string | number,
): Resource<z.infer<T>> {
  const queued = useRef<ReturnType<typeof latestOnly<number | string>> | undefined>(undefined);
  const [result, setResult] = useState<{
    path: string;
    client: Client;
    mark: number | string;
    data?: z.infer<T>;
    error?: unknown;
  }>();

  useEffect(() => {
    if (!path) return;
    const request = new AbortController();
    const queue = latestOnly<number | string>(async (revision) => {
      try {
        const data = await client.get(path, schema, request.signal);
        if (!request.signal.aborted) setResult({ client, path, mark: revision, data });
      } catch (error) {
        if (!request.signal.aborted) setResult({ client, path, mark: revision, error });
      }
    });
    queued.current = queue;
    return () => {
      queued.current = undefined;
      queue.close();
      request.abort();
    };
  }, [client, path, schema]);

  useEffect(() => queued.current?.push(mark), [client, path, schema, mark]);

  if (!path) return { loading: false };
  if (result?.client !== client || result.path !== path) return { loading: true };
  return { data: result.data, error: result.error, loading: result.mark !== mark };
}
