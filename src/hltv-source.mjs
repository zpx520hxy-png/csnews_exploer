const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Chrome/124.0 Safari/537.36";

export const HLTV_SOURCE = Object.freeze({
  name: "HLTV",
  baseUrl: "https://www.hltv.org",
  entrypoints: Object.freeze({
    home: "/",
    news: "/news",
    matches: "/matches",
    results: "/results",
    events: "/events",
    players: "/players",
    stats: "/stats",
    teamRanking: "/ranking/teams"
  })
});

export function hltvUrl(pathOrEntrypoint = "home") {
  const path = HLTV_SOURCE.entrypoints[pathOrEntrypoint] ?? pathOrEntrypoint;
  return new URL(path, `${HLTV_SOURCE.baseUrl}/`).toString();
}

export async function fetchHltvHtml(pathOrEntrypoint = "home", options = {}) {
  const url = hltvUrl(pathOrEntrypoint);
  const response = await fetch(url, {
    headers: {
      "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "accept-language": "en-US,en;q=0.9",
      "cache-control": "no-cache",
      "user-agent": options.userAgent ?? DEFAULT_USER_AGENT
    },
    signal: options.signal
  });

  if (!response.ok) {
    throw new Error(`HLTV returned HTTP ${response.status} for ${url}`);
  }

  return response.text();
}

export function htmlToVisibleText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/\r?\n\s*/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export async function fetchHltvText(pathOrEntrypoint = "home", options = {}) {
  const html = await fetchHltvHtml(pathOrEntrypoint, options);
  return htmlToVisibleText(html);
}
