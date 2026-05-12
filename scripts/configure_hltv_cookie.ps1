param(
    [string]$Cookie,
    [string]$UserAgent,
    [string]$EnvPath = ".env.local"
)

if (-not $Cookie) {
    $Cookie = Read-Host "Paste the full HLTV cookie header value"
}

if (-not $Cookie -or $Cookie.Trim().Length -lt 10) {
    Write-Error "Cookie is empty or too short."
    exit 2
}

$cookieValue = $Cookie.Trim()

if ($cookieValue -match '^\s*cookie\s*:') {
    $cookieValue = $cookieValue -replace '^\s*cookie\s*:\s*', ''
}

if ($cookieValue -notmatch '(^|;\s*)(cf_clearance|__cf_bm)=') {
    Write-Warning "This cookie does not contain cf_clearance or __cf_bm. HLTV may still return Cloudflare 403."
}

$targetPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $EnvPath))
$targetDir = Split-Path -Parent $targetPath

if ($targetDir) {
    New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
}

$existing = @()
if (Test-Path $targetPath) {
    $existing = Get-Content -Path $targetPath | Where-Object {
        $_ -notmatch '^\s*HLTV_COOKIE\s*=' -and $_ -notmatch '^\s*HLTV_USER_AGENT\s*='
    }
}

$existing += "HLTV_COOKIE=$cookieValue"

if ($UserAgent) {
    $existing += "HLTV_USER_AGENT=$($UserAgent.Trim())"
}

Set-Content -Path $targetPath -Value $existing -Encoding UTF8

Write-Host "Saved HLTV_COOKIE to $targetPath"
if ($UserAgent) {
    Write-Host "Saved HLTV_USER_AGENT to $targetPath"
}
Write-Host "Restart your MCP client, then run: npm.cmd run mcp:check"
