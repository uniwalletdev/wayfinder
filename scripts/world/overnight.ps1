# Runs the whole US + Canada mapping job unattended, start to finish.
# Same order as .github/workflows/world-data.yml, minus publishing:
#   1. OpenStreetMap indoor maps        (fetch-indoor)
#   2. building grounds / site maps     (fetch-campus, capped at 4 hours)
#   3. build the app's map files        (build)
#   4. maps from the hospitals' own floor-plan PDFs
#                                       (fetch-site-plans: find, approve, download, draw, build)
#   5. the list of map documents found  (discover-plans -> plan-candidates.csv)
# Nothing is published: it writes files in this folder, and the live database
# is not touched. Stages that fail are logged and the run carries on.
# Everything saves as it goes; starting it again continues where it stopped.
# Log: overnight-log.txt.   Start it with overnight.cmd.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$log = "overnight-log.txt"
$Countries = "US,CA"
function Log($m) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m"; Write-Host $line; Add-Content $log $line }

Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[Win.Power]::SetThreadExecutionState(0x80000001) | Out-Null   # stay awake until this script ends

# Run a node script. Retries when it stops with an error (the stages save
# progress, so each restart continues rather than starting over).
function Stage($name, $attempts, $scriptArgs) {
  for ($i = 1; $i -le $attempts; $i++) {
    Log "[$name] attempt $i of $attempts"
    & node @scriptArgs 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
    if ($LASTEXITCODE -eq 0) { Log "[$name] finished"; return $true }
    Log "[$name] stopped (exit $LASTEXITCODE)"
    if ($i -lt $attempts) { Start-Sleep -Seconds 120 }
  }
  Log "[$name] gave up; carrying on with the next stage"
  return $false
}

Log "=== start: $Countries ==="
if (-not (Test-Path "data/world/hospitals/US.json")) {
  Stage "hospital lists" 3 @("scripts/world/fetch-hospitals.mjs", "--countries", $Countries) | Out-Null
}
Stage "1 indoor maps (OpenStreetMap)"  5  @("scripts/world/fetch-indoor.mjs", "--countries", $Countries, "--max-detail", "400", "--reuse-days", "2") | Out-Null
Stage "2 grounds / site maps"          3  @("scripts/world/fetch-campus.mjs", "--countries", $Countries, "--reuse-days", "7", "--budget-min", "240") | Out-Null
Stage "3 build map files"              2  @("scripts/world/build.mjs") | Out-Null
Stage "4 maps from hospitals' own floor plans" 3 @("scripts/world/fetch-site-plans.mjs", "--countries", $Countries) | Out-Null
Stage "5 map documents list"           40 @("scripts/world/discover-plans.mjs", "--countries", $Countries) | Out-Null
Stage "5b retry failed sites"          10 @("scripts/world/discover-plans.mjs", "--countries", $Countries, "--retry-failed") | Out-Null
& node scripts/world/export-plan-candidates-csv.mjs 2>&1 | Tee-Object -FilePath $log -Append

# A short summary so the morning check is one look.
$venues = @(Get-ChildItem "public/world/venues" -Filter "*.json" -ErrorAction SilentlyContinue).Count
Log "=== all done. Map files built: $venues (public\world\venues). Document list: plan-candidates.csv. Full log: overnight-log.txt ==="
[Win.Power]::SetThreadExecutionState(0x80000000) | Out-Null
