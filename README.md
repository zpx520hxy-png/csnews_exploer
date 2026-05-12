# CS Data Flow

本项目把 HLTV 作为 Counter-Strike 信息源，并采用你选定的 `1 + 3` 方案：

- 新闻：优先使用 HLTV 官方 RSS，入口为 `https://www.hltv.org/rss/news`。
- 比赛/结果/排名/队伍/选手：通过本地 MCP server 封装非官方 `hltv` Node.js 库。

> 注意：`hltv` 是非官方库，可能受到 HLTV Cloudflare/反自动化策略影响。请保持低频调用，不要把它当作商业级稳定 API。

## 快速使用

安装依赖：

```powershell
npm.cmd install
```

抓取 HLTV RSS 新闻：

```powershell
npm.cmd run rss -- -Limit 10
```

验证本地 MCP 服务：

```powershell
npm.cmd run mcp:check
```

启动本地 MCP 服务：

```powershell
npm.cmd run mcp:hltv
```

## MCP 配置

项目根目录已经写好 `.mcp.json`：

```json
{
  "mcpServers": {
    "hltv-local": {
      "command": "node",
      "args": ["scripts/hltv-local-mcp.mjs"],
      "env": {
        "HLTV_CACHE_MS": "60000",
        "HLTV_RSS_CACHE_MS": "300000",
        "HLTV_TIMEOUT_MS": "20000"
      }
    }
  }
}
```

重启支持 MCP 的客户端后，可以直接调用 `hltv-local`。可用工具包括：

- `hltv_news_rss`：官方 RSS 新闻。
- `hltv_get_matches`：当前和即将进行的比赛。
- `hltv_get_results`：近期比赛结果，单次最多跨 2 页。
- `hltv_get_team_ranking`：队伍排名。
- `hltv_get_match`：按 match ID 查询比赛详情。
- `hltv_get_team`：按 team ID 查询队伍详情。
- `hltv_get_player`：按 player ID 查询选手详情。

## 仍可用的普通脚本

查看数据源配置：

```powershell
npm.cmd run source
```

低频抓取 HLTV 页面文本：

```powershell
npm.cmd run fetch:hltv -- /matches
npm.cmd run fetch:hltv -- /results
```

如果命令返回 403 或 Cloudflare 相关错误，说明直接 HTTP 访问被拦截，应改用 RSS、MCP 工具或浏览器人工确认。

## 文件说明

- `scripts/hltv-local-mcp.mjs`：本地 MCP server，整合 RSS 与非官方 `hltv` 库。
- `scripts/check-hltv-mcp.mjs`：本地 MCP 健康检查，会列出工具并调用一次 RSS。
- `scripts/fetch_hltv_rss.ps1`：独立 RSS 抓取脚本。
- `src/hltv-source.mjs`：低频页面请求与基础文本提取。
- `config/data_sources.json`：数据源与访问策略记录。

## 备用 Apify 文件

旧的 Apify 脚本仍保留为备用：

```powershell
npm.cmd run mcp:check:apify
npm.cmd run mcp:apify
```

当前默认 `.mcp.json` 不再使用 Apify，也不需要 `APIFY_TOKEN`。

## Cloudflare 处理

如果 `hltv_get_matches`、`hltv_get_results` 等非 RSS 工具返回 `Access denied`，说明当前网络被 HLTV Cloudflare 拦截。可以继续稳定使用 `hltv_news_rss`；非 RSS 页面需要换网络、使用你自己的代理，或给 MCP 进程提供有效浏览器 cookie。

可选环境变量：

```powershell
npm.cmd run cookie
npm.cmd run mcp:hltv
```

`npm.cmd run cookie` 会把你粘贴的 Cookie 保存到 `.env.local`。这个文件已在 `.gitignore` 中，不会进入 Git。

复制 Cookie 时，请从 Chrome DevTools 的 `Network` -> 具体 `www.hltv.org` 请求 -> `Request Headers` -> `cookie:` 复制整段值。最好包含 `cf_clearance=...` 或 `__cf_bm=...`。

也可以手动配置代理：

```powershell
$env:HLTV_PROXY_URL="http://127.0.0.1:8787/fetch?url={url}"
npm.cmd run mcp:hltv
```

`HLTV_PROXY_URL` 如果包含 `{url}`，服务会把目标 HLTV URL 编码后替换进去；否则会自动追加 `?url=<target>`。
