#!/usr/bin/env node

import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";

const require = createRequire(import.meta.url);
const { HLTV } = require("hltv");
const { gotScraping } = require("got-scraping");
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const envFileValues = {
  ...readEnvFile(resolve(projectRoot, ".env")),
  ...readEnvFile(resolve(projectRoot, ".env.local"))
};
const DEFAULT_RSS_URL = "https://www.hltv.org/rss/news";
const DEFAULT_USER_AGENT = "cs-data-flow-hltv-mcp/0.1";
const CACHE_MS = parsePositiveInteger(envValue("HLTV_CACHE_MS"), 60_000);
const RSS_CACHE_MS = parsePositiveInteger(envValue("HLTV_RSS_CACHE_MS"), 300_000);
const TIMEOUT_MS = parsePositiveInteger(envValue("HLTV_TIMEOUT_MS"), 20_000);
const hltvClient = createHltvClient();

const cache = new Map();
const rssParser = new XMLParser({
  ignoreAttributes: false,
  trimValues: true
});

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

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

function envValue(key) {
  return process.env[key] ?? envFileValues[key];
}

function ensureArray(value) {
  if (Array.isArray(value)) {
    return value;
  }

  if (value === undefined || value === null) {
    return [];
  }

  return [value];
}

function stripHtml(value) {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function sortObject(value) {
  if (Array.isArray(value)) {
    return value.map(sortObject);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, sortObject(entry)])
    );
  }

  return value;
}

function cacheKey(name, args) {
  return `${name}:${JSON.stringify(sortObject(args))}`;
}

async function cached(name, args, ttlMs, loader) {
  const key = cacheKey(name, args);
  const now = Date.now();
  const hit = cache.get(key);

  if (hit && now - hit.createdAt < ttlMs) {
    return {
      ...hit.value,
      cache: "hit"
    };
  }

  const value = await loader();
  cache.set(key, {
    createdAt: now,
    value
  });

  return {
    ...value,
    cache: "miss"
  };
}

function asJsonContent(payload) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2)
      }
    ]
  };
}

function asErrorContent(error, context) {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            ok: false,
            ...context,
            error: error instanceof Error ? error.message : String(error),
            note:
              "HLTV may block direct automated access. Keep calls low-frequency and prefer the official RSS tool for news."
          },
          null,
          2
        )
      }
    ]
  };
}

async function fetchText(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      headers: {
        accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        "user-agent": envValue("HLTV_USER_AGENT") ?? DEFAULT_USER_AGENT
      },
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

function proxiedUrl(url) {
  const proxyUrl = envValue("HLTV_PROXY_URL");

  if (!proxyUrl) {
    return url;
  }

  if (proxyUrl.includes("{url}")) {
    return proxyUrl.replace("{url}", encodeURIComponent(url));
  }

  const target = new URL(proxyUrl);
  target.searchParams.set("url", url);
  return target.toString();
}

function createHltvClient() {
  if (!envValue("HLTV_COOKIE") && !envValue("HLTV_PROXY_URL") && !envValue("HLTV_USER_AGENT")) {
    return HLTV;
  }

  return HLTV.createInstance({
    loadPage: async (url) => {
      const targetUrl = proxiedUrl(url);
      const response = await gotScraping({
        url: targetUrl,
        timeout: {
          request: TIMEOUT_MS
        },
        headers: {
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
          "accept-language": "en-US,en;q=0.9",
          "cache-control": "no-cache",
          pragma: "no-cache",
          referer: "https://www.hltv.org/",
          "sec-fetch-dest": "document",
          "sec-fetch-mode": "navigate",
          "sec-fetch-site": "same-origin",
          "sec-fetch-user": "?1",
          "upgrade-insecure-requests": "1",
          "user-agent": envValue("HLTV_USER_AGENT") ?? DEFAULT_USER_AGENT,
          ...(envValue("HLTV_COOKIE") ? { cookie: envValue("HLTV_COOKIE") } : {})
        }
      });

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw new Error(`HTTP ${response.statusCode} for ${url}`);
      }

      return response.body;
    }
  });
}

async function fetchWithBrowserHeaders(url) {
  const response = await gotScraping({
    url,
    timeout: {
      request: TIMEOUT_MS
    },
    headers: {
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "user-agent": envValue("HLTV_USER_AGENT") ?? DEFAULT_USER_AGENT,
      ...(envValue("HLTV_COOKIE") ? { cookie: envValue("HLTV_COOKIE") } : {})
    }
  });

  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error(`HTTP ${response.statusCode} for ${url}`);
  }

  return response.body;
}

async function fetchWithNodeFetch(url) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(url, {
          headers: {
            accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "accept-language": "en-US,en;q=0.9",
            "user-agent": envValue("HLTV_USER_AGENT") ?? DEFAULT_USER_AGENT,
            ...(envValue("HLTV_COOKIE") ? { cookie: envValue("HLTV_COOKIE") } : {})
          },
          signal: controller.signal
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
        }

        return await response.text();
      } finally {
        clearTimeout(timeout);
      }
}

async function fetchRssNews({ feedUrl, limit }) {
  return cached("hltv_news_rss", { feedUrl, limit }, RSS_CACHE_MS, async () => {
    const xml = await fetchText(feedUrl);
    const parsed = rssParser.parse(xml);
    const channel = parsed?.rss?.channel ?? {};
    const items = ensureArray(channel.item)
      .slice(0, limit)
      .map((item) => ({
        title: stripHtml(item.title),
        link: String(item.link ?? ""),
        published: String(item.pubDate ?? ""),
        summary: stripHtml(item.description),
        guid: typeof item.guid === "object" ? String(item.guid["#text"] ?? "") : String(item.guid ?? "")
      }));

    return {
      ok: true,
      source: "HLTV official RSS",
      sourceUrl: feedUrl,
      title: stripHtml(channel.title),
      fetchedAt: new Date().toISOString(),
      count: items.length,
      items
    };
  });
}

async function callHltv(name, args, loader) {
  return cached(name, args, CACHE_MS, async () => {
    const data = await loader();

    return {
      ok: true,
      source: "HLTV via unofficial hltv Node.js library",
      fetchedAt: new Date().toISOString(),
      data
    };
  });
}

function limited(items, limit) {
  return Array.isArray(items) ? items.slice(0, limit) : items;
}

const server = new McpServer({
  name: "hltv-local",
  version: "0.1.0"
});

server.registerTool(
  "hltv_news_rss",
  {
    description:
      "Fetch latest Counter-Strike news from HLTV's official RSS feed. Prefer this for news because it does not scrape HTML pages.",
    inputSchema: z.object({
      limit: z.number().int().min(1).max(50).optional().describe("Maximum RSS items to return. Default: 10."),
      feedUrl: z.string().url().optional().describe("RSS feed URL. Default: HLTV news RSS.")
    })
  },
  async ({ limit = 10, feedUrl = DEFAULT_RSS_URL }) => {
    try {
      return asJsonContent(await fetchRssNews({ feedUrl, limit }));
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_news_rss",
        feedUrl
      });
    }
  }
);

server.registerTool(
  "hltv_get_matches",
  {
    description:
      "Fetch live and upcoming matches using the unofficial hltv library. This may be affected by HLTV anti-bot protections.",
    inputSchema: z.object({
      limit: z.number().int().min(1).max(100).optional().describe("Maximum matches to return. Default: 25."),
      teamIds: z.array(z.number().int()).optional().describe("Optional HLTV team IDs to filter by."),
      eventIds: z.array(z.number().int()).optional().describe("Optional HLTV event IDs to filter by."),
      eventType: z.string().optional().describe("Optional hltv library event type filter."),
      filter: z.string().optional().describe("Optional hltv library match filter.")
    })
  },
  async ({ limit = 25, teamIds, eventIds, eventType, filter }) => {
    const options = {
      teamIds,
      eventIds,
      eventType,
      filter
    };

    try {
      const result = await callHltv("getMatches", options, async () =>
        limited(await hltvClient.getMatches(sortObject(options)), limit)
      );
      return asJsonContent({ ...result, count: result.data.length });
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_get_matches",
        options
      });
    }
  }
);

server.registerTool(
  "hltv_get_results",
  {
    description:
      "Fetch recent match results using the unofficial hltv library. Pages are capped to avoid accidental high-volume requests.",
    inputSchema: z.object({
      limit: z.number().int().min(1).max(100).optional().describe("Maximum results to return. Default: 25."),
      startPage: z.number().int().min(0).optional().describe("HLTV results start page. Default: 0."),
      endPage: z.number().int().min(1).optional().describe("HLTV results end page. Default: 1. Maximum span is 2 pages."),
      teamId: z.number().int().optional().describe("Optional HLTV team ID."),
      eventId: z.number().int().optional().describe("Optional HLTV event ID.")
    })
  },
  async ({ limit = 25, startPage = 0, endPage = 1, teamId, eventId }) => {
    if (endPage < startPage) {
      return asErrorContent(new Error("endPage must be greater than or equal to startPage."), {
        tool: "hltv_get_results"
      });
    }

    if (endPage - startPage > 2) {
      return asErrorContent(new Error("Result page span is capped at 2 pages per call."), {
        tool: "hltv_get_results"
      });
    }

    const options = {
      startPage,
      endPage,
      teamID: teamId,
      eventID: eventId
    };

    try {
      const result = await callHltv("getResults", options, async () =>
        limited(await hltvClient.getResults(sortObject(options)), limit)
      );
      return asJsonContent({ ...result, count: result.data.length });
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_get_results",
        options
      });
    }
  }
);

server.registerTool(
  "hltv_get_team_ranking",
  {
    description: "Fetch HLTV team ranking using the unofficial hltv library.",
    inputSchema: z.object({
      limit: z.number().int().min(1).max(100).optional().describe("Maximum teams to return. Default: 30."),
      year: z.number().int().optional().describe("Optional ranking year."),
      month: z.string().optional().describe("Optional lowercase month name, for example 'may'."),
      day: z.number().int().optional().describe("Optional ranking day."),
      country: z.string().optional().describe("Optional country filter, capitalized as HLTV expects.")
    })
  },
  async ({ limit = 30, year, month, day, country }) => {
    const options = {
      year,
      month,
      day,
      country
    };

    try {
      const result = await callHltv("getTeamRanking", options, async () =>
        limited(await hltvClient.getTeamRanking(sortObject(options)), limit)
      );
      return asJsonContent({ ...result, count: result.data.length });
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_get_team_ranking",
        options
      });
    }
  }
);

server.registerTool(
  "hltv_get_match",
  {
    description: "Fetch one match by HLTV match ID using the unofficial hltv library.",
    inputSchema: z.object({
      id: z.number().int().positive().describe("HLTV match ID.")
    })
  },
  async ({ id }) => {
    try {
      return asJsonContent(await callHltv("getMatch", { id }, () => hltvClient.getMatch({ id })));
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_get_match",
        id
      });
    }
  }
);

server.registerTool(
  "hltv_get_team",
  {
    description: "Fetch one team by HLTV team ID using the unofficial hltv library.",
    inputSchema: z.object({
      id: z.number().int().positive().describe("HLTV team ID.")
    })
  },
  async ({ id }) => {
    try {
      return asJsonContent(await callHltv("getTeam", { id }, () => hltvClient.getTeam({ id })));
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_get_team",
        id
      });
    }
  }
);

server.registerTool(
  "hltv_get_player",
  {
    description: "Fetch one player by HLTV player ID using the unofficial hltv library.",
    inputSchema: z.object({
      id: z.number().int().positive().describe("HLTV player ID.")
    })
  },
  async ({ id }) => {
    try {
      return asJsonContent(await callHltv("getPlayer", { id }, () => hltvClient.getPlayer({ id })));
    } catch (error) {
      return asErrorContent(error, {
        tool: "hltv_get_player",
        id
      });
    }
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
