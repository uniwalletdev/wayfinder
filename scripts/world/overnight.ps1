# Runs the US + Canada map discovery start to finish, unattended.
#  - keeps Windows awake while it runs (the screen may still turn off)
#  - restarts the crawl if it stops, and picks up where it left off
#  - retries sites that failed, then writes plan-candidates.csv for Excel
#  - logs everything to overnight-log.txt
# Start it with overnight.cmd in the wayfinder folder.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$log = "overnight-log.txt"
function Log($m) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m"; Write-Host $line; Add-Content $log $line }

Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[Win.Power]::SetThreadExecutionState(0x80000001) | Out-Null   # stay awake until this script ends

function Crawl($extra) {
  # up to 40 attempts: the crawler saves progress, so each restart continues
  for ($i = 1; $i -le 40; $i++) {
    Log "crawl attempt $i $extra"
    & node scripts/world/discover-plans.mjs --countries US,CA @extra 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
    if ($LASTEXITCODE -eq 0) { return $true }
    Log "crawl stopped (exit $LASTEXITCODE); waiting 2 minutes, then continuing"
    Start-Sleep -Seconds 120
  }
  return $false
}

Log "=== start: all US and Canada sites ==="
if (Crawl @()) { Log "main crawl finished" } else { Log "main crawl gave up after 40 attempts; run overnight.cmd again to continue" }
Log "=== retrying failed sites ==="
Crawl @("--retry-failed") | Out-Null
& node scripts/world/export-plan-candidates-csv.mjs 2>&1 | Tee-Object -FilePath $log -Append
Log "=== all done. Open plan-candidates.csv in Excel ==="
[Win.Power]::SetThreadExecutionState(0x80000000) | Out-Null
