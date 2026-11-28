# Every map a country's hospitals publish (the US unless countries are given) on its own website, as a PDF or
# as a picture (JPEG, PNG, GIF, WebP), for every US hospital that records a
# website. Unattended and resumable: start it again and it carries on.
#   0. installs the OCR reader for picture maps on this computer (once)
#   1. the US hospital list (kept for a week)
#   2. searches every hospital website for map documents and map pictures
#   3. has another go at the sites that failed
#   3a. searches again, in a real browser, the sites that refused plain requests
#   3b. reads the maps found on shared health-system websites for the name of
#      the hospital printed on them
#   4. downloads, reads and builds the maps (PDFs and pictures)
#   5. writes maps-review.csv: which maps can be added to the app
# Nothing is published and the live app is not changed. Log: usa-log.txt.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
# Countries as the first argument (harvest.cmd CA,AU,NZ,IE); the US by default.
# The command prompt splits "CA,AU" at the commas, so join whatever arrives.
$given = @($args | ForEach-Object { "$_".Split(",") } | Where-Object { $_.Trim() } | ForEach-Object { $_.Trim().ToUpper() })
$Countries = if ($given.Count) { $given -join "," } else { "US" }
$log = if ($Countries -eq "US") { "usa-log.txt" } else { "harvest-log.txt" }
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

Log "=== start: $Countries, hospital maps as PDFs and pictures ==="
# The OCR reader for picture maps and the real browser for sites that refuse
# plain requests, installed together: npm removes "--no-save" packages it was
# not asked for in the same command.
& node -e "require.resolve('tesseract.js');require.resolve('@tesseract.js-data/eng/package.json');require.resolve('playwright')" 2>$null
if ($LASTEXITCODE -ne 0) {
  Log "[0] installing the OCR reader and the real browser"
  & npm install --no-save tesseract.js@6.0.1 "@tesseract.js-data/eng@1.0.0" playwright@1.49.1 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
}
& npx playwright install chromium 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
Stage "1 hospital lists"            3  @("scripts/world/fetch-hospitals.mjs", "--countries", $Countries, "--reuse-days", "7") | Out-Null
Stage "2 search hospital websites"    40 @("scripts/world/discover-plans.mjs", "--countries", $Countries) | Out-Null
Stage "3 retry the sites that failed" 10 @("scripts/world/discover-plans.mjs", "--countries", $Countries, "--retry-failed") | Out-Null
Stage "3a real-browser search of the sites that refused" 3 @("scripts/world/browser-crawl.mjs", "--countries", $Countries) | Out-Null
Stage "3b read maps on shared websites" 3 @("scripts/world/attribute-shared.mjs", "--countries", $Countries) | Out-Null
Stage "4 build maps (PDFs and pictures)" 3 @("scripts/world/site-plans/more-maps.mjs", "--countries", $Countries) | Out-Null
Stage "5 review list"                 2  @("scripts/world/publish-site-plans.mjs", "--review-csv", "maps-review.csv") | Out-Null
& node scripts/world/export-plan-candidates-csv.mjs 2>&1 | Tee-Object -FilePath $log -Append | Out-Null

$venues = @(Get-ChildItem "public/world/venues" -Filter "*.json" -ErrorAction SilentlyContinue).Count
Log "=== all done ($Countries). Maps built on this computer (all countries): $venues. Review list: maps-review.csv. Log: $log ==="
[Win.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
