param(
    [string]$FeedUrl = "https://www.hltv.org/rss/news",
    [int]$Limit = 10,
    [int]$TimeoutSec = 20,
    [string]$Output
)

if ($Limit -lt 1) {
    Write-Error "Limit must be at least 1."
    exit 2
}

function ConvertTo-PlainText {
    param([object]$Value)

    if ($null -eq $Value) {
        return ""
    }

    $text = [string]$Value
    $text = [regex]::Replace($text, "<[^>]+>", " ")
    $text = [System.Net.WebUtility]::HtmlDecode($text)
    $text = [regex]::Replace($text, "\s+", " ")
    return $text.Trim()
}

$headers = @{
    "User-Agent" = "Mozilla/5.0 (compatible; hltv-rss-reader/1.0)"
}

try {
    $response = Invoke-WebRequest -Uri $FeedUrl -Headers $headers -UseBasicParsing -TimeoutSec $TimeoutSec
    [xml]$rss = $response.Content
} catch {
    Write-Error "Failed to fetch or parse RSS: $($_.Exception.Message)"
    exit 1
}

$items = @($rss.rss.channel.item | Select-Object -First $Limit | ForEach-Object {
    [pscustomobject]@{
        title = ConvertTo-PlainText $_.title
        link = ConvertTo-PlainText $_.link
        published = ConvertTo-PlainText $_.pubDate
        summary = ConvertTo-PlainText $_.description
    }
})

$json = $items | ConvertTo-Json -Depth 5

if ($Output) {
    $outputPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $Output))
    $outputDir = Split-Path -Parent $outputPath
    if ($outputDir) {
        New-Item -ItemType Directory -Force -Path $outputDir | Out-Null
    }
    Set-Content -Path $outputPath -Value $json -Encoding UTF8
} else {
    $json
}
