# Site maps of hospital grounds from OpenStreetMap, for every country, one at a
# time: the hospital list, the grounds (named buildings, entrances, car parks,
# paths), then the site maps built and put in the app
# (scripts/world/grounds-local.mjs).
# It never touches the maps built from hospitals' own PDFs and pictures: those
# hospitals are skipped, and in the app only hospitals with no map get one.
# Every map it adds is listed in published-grounds.txt; to take them all out:
#   node scripts/world/grounds-local.mjs --undo --apply
# A country whose grounds all came in is written to grounds-done.txt and
# skipped next time; one with squares missing gets its maps from the rest and
# carries on where it stopped, in a later pass or the next run.
# Start it with grounds.cmd. Not at the same time as another run.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$log = "grounds-log.txt"
function Log($m) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m"; Write-Host $line
  for ($t = 0; $t -lt 5; $t++) { try { Add-Content $log $line -ErrorAction Stop; return } catch { Start-Sleep -Milliseconds 500 } }
}
Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[Win.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null   # stay awake until this script ends
function Run($name, $attempts, $scriptArgs) {
  for ($i = 1; $i -le $attempts; $i++) {
    & node @scriptArgs 2>&1 | Tee-Object -FilePath $log -Append | Write-Host
    if ($LASTEXITCODE -eq 0) { return $true }
    Log "[$name] stopped (exit $LASTEXITCODE), attempt $i of $attempts"
    if ($i -lt $attempts) { Start-Sleep -Seconds 120 }
  }
  return $false
}

# Countries with lots of hospitals and well-mapped grounds first; the UK has
# its own maps. The 14 countries the GitHub run already covered come last
# (their site maps are refreshed). Everything else OpenStreetMap knows goes in
# between.
$first = @("FR","IT","ES","PL","JP","KR","TR","RU","UA","CZ","PT","SE","NO","FI","GR","HU","RO","SK","SI","HR","BG","RS",
           "CA","AU","NZ","BR","MX","AR","CO","CL","PE","IN","ID","PH","MY","TH","VN","CN","TW","IL","SA","AE","IR","EG","MA","DZ","TN")
$last  = @("LU","BE","NL","CH","AT","DE","DK","IE","US","NG","GH","KE","ZA","EG")
$all = @()
if (Test-Path "data/world/countries.json") { $all = @((Get-Content "data/world/countries.json" -Raw | ConvertFrom-Json).PSObject.Properties.Name) }
$order = @($first + ($all | Sort-Object) + $last | Where-Object { $_ -match '^[A-Z]{2}$' -and $_ -ne "GB" } | Select-Object -Unique)
# A country in both lists goes last.
$order = @(($order | Where-Object { $last -notcontains $_ }) + $last)

$doneFile = "grounds-done.txt"
# A country is not done if its hospital list is empty: that is usually a
# server that had no data that day (Japan once came back with none), so it is
# asked for again.
function EmptyList($cc) {
  $f = "data/world/hospitals/$cc.json"
  if (-not (Test-Path $f)) { return $false }
  return [bool](Select-String -Path $f -Pattern '"hospitals":\[\]' -Quiet)
}
function LoadDone {
  if (-not (Test-Path $doneFile)) { return @() }
  return @(Get-Content $doneFile | ForEach-Object { $_.Trim() } | Where-Object { $_ -and -not (EmptyList $_) })
}
$done = LoadDone
# A country whose grounds came in only in part gets its site maps from what
# came in, and comes round again in the next pass (up to three), which asks
# only for the missing squares: the servers are often less busy by then.
for ($pass = 1; $pass -le 3; $pass++) {
  $done = LoadDone
  $todo = @($order | Where-Object { $done -notcontains $_ })
  if (-not $todo.Count) { break }
  Log "=== grounds, pass $($pass): $($todo.Count) countries to do ($($done.Count) done already) ==="
  $partial = 0
  foreach ($cc in $todo) {
    Log "=============================== $cc (pass $pass) ==============================="
    Run "hospital list" 3 @("scripts/world/fetch-hospitals.mjs", "--countries", $cc, "--reuse-days", "30") | Out-Null
    if (-not (Test-Path "data/world/hospitals/$cc.json")) { Log "$($cc): no hospital list; skipped"; continue }
    Run "grounds" 2 @("scripts/world/fetch-campus.mjs", "--countries", $cc, "--reuse-days", "30") | Out-Null
    # Exit 0: built from all its grounds. Exit 4: built from part of them.
    for ($i = 1; $i -le 2; $i++) {
      & node scripts/world/grounds-local.mjs --countries $cc --apply 2>&1 | Tee-Object -FilePath $log -Append | Write-Host
      $code = $LASTEXITCODE
      if ($code -eq 0 -or $code -eq 4) { break }
      Log "[site maps] stopped (exit $code), attempt $i of 2"
      if ($i -lt 2) { Start-Sleep -Seconds 120 }
    }
    if ($code -eq 0 -and -not (EmptyList $cc)) { Add-Content $doneFile $cc }
    elseif ($code -eq 4) { $partial++; Log "$($cc): site maps added from the grounds fetched so far; the rest next pass" }
    # The servers refused this computer even after waiting: asking at once for
    # the next country only prolongs it. Rest an hour first.
    $down = $false
    try { $down = [bool](Get-Content "data/world/campus-raw/status.json" -Raw | ConvertFrom-Json).serversDown } catch { }
    if ($down) {
      Log "OpenStreetMap's servers are refusing this computer; resting 60 minutes before the next country (check https://overpass-api.de/api/status)"
      Start-Sleep -Seconds 3600
    }
  }
  if (-not $partial) { break }
}
$n = if (Test-Path "published-grounds.txt") { @(Get-Content "published-grounds.txt" | Where-Object { $_ -and -not $_.StartsWith("#") }).Count } else { 0 }
Log "=== grounds done. Site maps added to the app by this computer so far: $n (list: published-grounds.txt) ==="
[Win.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
