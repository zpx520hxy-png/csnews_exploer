import { spawn } from "node:child_process";

const args = process.argv.slice(2);
const includeHltv = args.includes("--include-hltv");
const limitArg = args.find((arg) => /^\d+$/.test(arg));
const limit = Number.parseInt(limitArg ?? "3", 10);
const child = spawn(process.execPath, ["scripts/hltv-local-mcp.mjs"], {
  stdio: ["pipe", "pipe", "pipe"],
  env: process.env
});

let nextId = 1;
let stdout = "";
let stderr = "";
const pending = new Map();

function send(message) {
  child.stdin.write(`${JSON.stringify(message)}\n`);
}

function request(method, params = {}) {
  const id = nextId;
  nextId += 1;
  send({
    jsonrpc: "2.0",
    id,
    method,
    params
  });

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Timed out waiting for ${method}`));
    }, 30_000);

    pending.set(id, {
      resolve,
      reject,
      timeout,
      method
    });
  });
}

function notify(method, params = {}) {
  send({
    jsonrpc: "2.0",
    method,
    params
  });
}

function handleLine(line) {
  if (!line.trim()) {
    return;
  }

  const message = JSON.parse(line);
  if (!message.id || !pending.has(message.id)) {
    return;
  }

  const entry = pending.get(message.id);
  pending.delete(message.id);
  clearTimeout(entry.timeout);

  if (message.error) {
    entry.reject(new Error(`${entry.method} failed: ${JSON.stringify(message.error)}`));
    return;
  }

  entry.resolve(message.result);
}

child.stdout.on("data", (chunk) => {
  stdout += chunk.toString("utf8");
  const lines = stdout.split(/\r?\n/);
  stdout = lines.pop() ?? "";

  for (const line of lines) {
    handleLine(line);
  }
});

child.stderr.on("data", (chunk) => {
  stderr += chunk.toString("utf8");
});

try {
  await request("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: {
      name: "cs-data-flow-hltv-check",
      version: "0.1.0"
    }
  });
  notify("notifications/initialized");

  const tools = await request("tools/list");
  const toolNames = tools.tools.map((tool) => tool.name);

  console.log("HLTV local MCP is reachable.");
  console.log(`Loaded ${toolNames.length} tool(s):`);
  for (const toolName of toolNames) {
    console.log(`- ${toolName}`);
  }

  const news = await request("tools/call", {
    name: "hltv_news_rss",
    arguments: {
      limit: Number.isFinite(limit) ? Math.max(1, Math.min(limit, 10)) : 3
    }
  });

  const text = news.content?.[0]?.text ?? "{}";
  const parsed = JSON.parse(text);

  if (news.isError || parsed.ok === false) {
    throw new Error(`RSS tool failed: ${text}`);
  }

  console.log(`RSS check returned ${parsed.count ?? 0} item(s).`);

  if (parsed.items?.[0]) {
    console.log(`Latest: ${parsed.items[0].title}`);
  }

  if (includeHltv) {
    const matches = await request("tools/call", {
      name: "hltv_get_matches",
      arguments: {
        limit: 3
      }
    });

    const matchesText = matches.content?.[0]?.text ?? "{}";
    const matchesParsed = JSON.parse(matchesText);

    if (matches.isError || matchesParsed.ok === false) {
      throw new Error(`HLTV library check failed: ${matchesText}`);
    }

    console.log(`HLTV library check returned ${matchesParsed.count ?? 0} match(es).`);
    if (matchesParsed.data?.[0]) {
      const firstMatch = matchesParsed.data[0];
      const team1 = firstMatch.team1?.name ?? "TBD";
      const team2 = firstMatch.team2?.name ?? "TBD";
      console.log(`First match: ${team1} vs ${team2}`);
    }

    const ranking = await request("tools/call", {
      name: "hltv_get_team_ranking",
      arguments: {
        limit: 5
      }
    });

    const rankingText = ranking.content?.[0]?.text ?? "{}";
    const rankingParsed = JSON.parse(rankingText);

    if (ranking.isError || rankingParsed.ok === false) {
      throw new Error(`HLTV ranking check failed: ${rankingText}`);
    }

    console.log(`HLTV ranking check returned ${rankingParsed.count ?? 0} team(s).`);
    if (rankingParsed.data?.[0]) {
      console.log(`Top team: ${rankingParsed.data[0].team?.name ?? rankingParsed.data[0].name ?? "unknown"}`);
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  if (stderr.trim()) {
    console.error(stderr.trim());
  }
  process.exitCode = 1;
} finally {
  child.stdin.end();
  child.kill();
}
