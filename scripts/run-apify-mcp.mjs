import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const APIFY_MCP_URL =
  "https://mcp.apify.com/?tools=paco_nassa/hltv-org-live-and-upcoming-matches,paco_nassa/hltv-org-team-ranking&telemetry-enabled=false";

function readEnvFile(path) {
  if (!existsSync(path)) {
    return {};
  }

  const values = {};
  const content = readFileSync(path, "utf8");

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const equalsIndex = line.indexOf("=");
    if (equalsIndex === -1) {
      continue;
    }

    const key = line.slice(0, equalsIndex).trim();
    const value = line.slice(equalsIndex + 1).trim().replace(/^["']|["']$/g, "");
    values[key] = value;
  }

  return values;
}

function getApifyToken() {
  const localEnv = readEnvFile(resolve(".env.local"));
  const env = readEnvFile(resolve(".env"));

  return process.env.APIFY_TOKEN || localEnv.APIFY_TOKEN || env.APIFY_TOKEN || "";
}

const token = getApifyToken();

if (!token || token.includes("your_token_here")) {
  console.error(
    "APIFY_TOKEN is missing. Run scripts/configure_apify_token.ps1 -Token <your Apify token>, then restart the MCP client."
  );
  process.exit(2);
}

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const child = spawn(
  npx,
  [
    "-y",
    "mcp-remote@latest",
    APIFY_MCP_URL,
    "--header",
    `Authorization:Bearer ${token}`
  ],
  {
    stdio: ["pipe", "pipe", "pipe"],
    env: process.env
  }
);

process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 1);
});
