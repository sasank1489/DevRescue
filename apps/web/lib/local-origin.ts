export function apiOrigin(port = "3001") {
  if (!/^\d{4,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw new Error("Invalid configured local API port");
  return "http://127.0.0.1:" + Number(port);
}
