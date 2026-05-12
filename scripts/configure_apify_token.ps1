param(
    [Parameter(Mandatory = $true)]
    [string]$Token,

    [ValidateSet("Project", "User", "Both")]
    [string]$Scope = "Project"
)

if ([string]::IsNullOrWhiteSpace($Token)) {
    Write-Error "Token must not be empty."
    exit 2
}

if ($Scope -eq "Project" -or $Scope -eq "Both") {
    $envPath = Join-Path (Get-Location) ".env.local"
    Set-Content -Path $envPath -Value "APIFY_TOKEN=$Token" -Encoding UTF8
    Write-Output "Wrote project token to .env.local"
}

if ($Scope -eq "User" -or $Scope -eq "Both") {
    [Environment]::SetEnvironmentVariable("APIFY_TOKEN", $Token, "User")
    Write-Output "Wrote APIFY_TOKEN to the Windows user environment. Restart Codex/terminal to pick it up."
}

Write-Output "Run npm.cmd run mcp:check to verify the Apify MCP connection."
