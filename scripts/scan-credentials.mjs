import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";

const paths = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  {
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
  },
).split("\0");
const rules = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["Gemini key", /\bAIza[A-Za-z0-9_-]{35}\b/],
  ["Groq key", /\bgsk_[A-Za-z0-9]{40,}\b/],
  ["OpenRouter key", /\bsk-or-v1-[a-f0-9]{40,}\b/i],
  ["GitHub credential", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  [
    "local credential assignment",
    /^\s*(?:OPERATOR|DEMO)_TOKEN\s*=\s*["']?(?!(?:replace-with-|synthetic-))[A-Za-z0-9_-]{24,128}["']?\s*$/m,
  ],
];
let reviewed = 0;
let findings = 0;
for (const path of new Set(paths.filter(Boolean))) {
  const filename = path.split("/").at(-1);
  if (/^\.env(?:\.|$)/.test(filename) && !filename.endsWith(".example")) {
    console.error(path + " [tracked environment file]");
    findings++;
    continue;
  }
  let file;
  try {
    file = lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") continue;
    throw error;
  }
  if (!file.isFile() || file.size > 2 * 1024 * 1024) continue;
  const buffer = readFileSync(path);
  if (buffer.includes(0)) continue;
  reviewed++;
  const source = buffer.toString("utf8");
  for (const [name, pattern] of rules) {
    if (!pattern.test(source)) continue;
    console.error(path + " [" + name + "]");
    findings++;
  }
}
console.log("Credential scan: " + reviewed + " text files, " + findings + " findings.");
if (findings) process.exitCode = 1;
