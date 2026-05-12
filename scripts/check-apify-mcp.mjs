import { existsSync, readFileSync } from "node:fs";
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

function parseJsonRpcBody(text) {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }

  if (trimmed.startsWith("{")) {
    return JSON.parse(trimmed);
  }

  const data = trimmed
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n");

  return data ? JSON.parse(data) : null;
}

async function postMcp(body, token, sessionId) {
  const response = await fetch(APIFY_MCP_URL, {
    method: "POST",
    headers: {
      "accept": "application/json, text/event-stream",
      "authorization": `Bearer ${token}`,
      "content-type": "application/json",
      ...(sessionId ? { "mcp-session-id": sessionId } : {})
    },
    body: JSON.stringify(body)
  });

  const text = await response.text();
  return {
    ok: response.ok,
    status: response.status,
    sessionId: response.headers.get("mcp-session-id") || sessionId,
    body: text ? parseJsonRpcBody(text) : null,
    raw: text
  };
}

const token = getApifyToken();

if (!token || token.includes("your_token_here")) {
  console.error("APIFY_TOKEN is missing.");
  console.error("Create .env.local with APIFY_TOKEN=... or run:");
  console.error("powershell -ExecutionPolicy Bypass -File scripts/configure_apify_token.ps1 -Token <your Apify token>");
  process.exit(2);
}

const init = await postMcp(
  {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: {
        name: "cs-data-flow-check",
        version: "0.1.0"
      }
    }
  },
  token
);

if (!init.ok) {
  console.error(`Apify MCP initialize failed: HTTP ${init.status}`);
  console.error(init.raw);
  process.exit(1);
}

await postMcp(
  {
    jsonrpc: "2.0",
    method: "notifications/initialized",
    params: {}
  },
  token,
  init.sessionId
);

const tools = await postMcp(
  {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list",
    params: {}
  },
  token,
  init.sessionId
);

if (!tools.ok) {
  console.error(`Apify MCP tools/list failed: HTTP ${tools.status}`);
  console.error(tools.raw);
  process.exit(1);
}

const toolNames = tools.body?.result?.tools?.map((tool) => tool.name) ?? [];

console.log("Apify MCP is reachable.");
console.log(`Loaded ${toolNames.length} tool(s):`);
for (const toolName of toolNames) {
  console.log(`- ${toolName}`);
}
