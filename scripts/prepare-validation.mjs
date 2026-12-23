import { mkdir, writeFile } from "node:fs/promises";

const packageNames = [
  "busybox-1.37.0-r35.apk",
  "busybox-binsh-1.37.0-r35.apk",
  "ssl_client-1.37.0-r35.apk",
  "libcrypto3-3.5.10-r0.apk",
  "libssl3-3.5.10-r0.apk",
  "zlib-1.4-r0.apk",
];
const repository = "https://dl-cdn.alpinelinux.org/alpine/v3.24/main/x86_64/";
const location = new URL("../docker/.validation-apk/", import.meta.url);
await mkdir(location, { recursive: true });
for (const name of packageNames) {
  const response = await fetch(repository + name, {
    redirect: "error",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok || !response.body) throw new Error("Alpine package unavailable: " + name);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 8 * 1024 * 1024) throw new Error("Alpine package too large: " + name);
    chunks.push(chunk);
  }
  if (!bytes) throw new Error("Empty Alpine package: " + name);
  await writeFile(new URL(name, location), Buffer.concat(chunks, bytes));
  console.log(name + " " + bytes + " bytes");
}
console.log("Alpine archives downloaded. The offline Docker build verifies package signatures.");
