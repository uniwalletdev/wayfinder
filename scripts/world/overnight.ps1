# Runs the hospital-PDF indoor map job for the US and Canada, unattended.
# Uses ONLY the maps hospitals publish on their own websites. No OpenStreetMap
# map data is used.
#   1. fetch-site-plans: find each hospital's floor-plan PDFs, keep the high
#      confidence ones on the hospital's own website, download them, draw each
#      PDF page as a map and place the rooms from the PDF's own text.
#   2. discover-plans: the full list of map documents found, including the ones
#      that were not good enough to build automatically -> plan-candidates.csv
# Nothing is published: it writes files in this folder and the live database is
# not touched. Log: overnight-log.txt. Start it with overnight.cmd. Starting it
# again continues where it stopped.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$log = "overnight-log.txt"
$Countries = "US,CA"
function Log($m) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m"; Write-Host $line; Add-Content $log $line }

Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[Win.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null   # stay awake until this script ends

function Stage($name, $attempts, $scriptArgs) {
  for ($i = 1; $i -le $attempts; $i++) {
    Log "[$name] attempt $i of $attempts"
    & node @scriptArgs 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
    if ($LASTEXITCODE -eq 0) { Log "[$name] finished"; return $true }
    Log "[$name] stopped (exit $LASTEXITCODE)"
    if ($i -lt $attempts) { Start-Sleep -Seconds 120 }
  }
  Log "[$name] gave up; carrying on"
  return $false
}

Log "=== start: $Countries, hospital PDF maps only ==="
if (-not (Test-Path "data/world/hospitals/US.json")) {
  Stage "hospital lists" 3 @("scripts/world/fetch-hospitals.mjs", "--countries", $Countries) | Out-Null
}
Stage "1 build maps from hospital PDFs" 3  @("scripts/world/fetch-site-plans.mjs", "--countries", $Countries) | Out-Null
Stage "2 map documents list"            40 @("scripts/world/discover-plans.mjs", "--countries", $Countries) | Out-Null
Stage "2b retry failed sites"           10 @("scripts/world/discover-plans.mjs", "--countries", $Countries, "--retry-failed") | Out-Null
& node scripts/world/export-plan-candidates-csv.mjs 2>&1 | Tee-Object -FilePath $log -Append

$venues = @(Get-ChildItem "public/world/venues" -Filter "*.json" -ErrorAction SilentlyContinue).Count
Log "=== all done. Maps built from PDFs: $venues (public\world\venues). Document list: plan-candidates.csv. Log: overnight-log.txt ==="
[Win.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
