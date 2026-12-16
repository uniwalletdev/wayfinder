# The next big batch, one country at a time, each through the full unattended
# run (scripts/world/usa.ps1): the hospital list, more websites from Wikidata,
# the website search, the retry, the real-browser search, the Internet
# Archive's saved copies, the shared-website reading, the build and the review
# list. Nothing is published.
# Countries whose hospital websites the search already understands: English
# (South and South-East Asia, the Gulf, the Caribbean) and Spanish and
# Portuguese (Latin America). Biggest likely yield first.
# A country that finishes is written to world-done.txt and skipped next time;
# stopping and starting again carries on where it stopped (every stage resumes).
# One marked done without a hospital list (Puerto Rico, before the list knew
# where to find it) is done again.
# Start it with world.cmd.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$Countries = @(
  # English-language hospital websites
  "IN","SG","MY","PH","AE","SA","QA","IL","PK","LK","BD","KW","BH","OM","JO","NP","JM","TT","PR",
  # Latin America
  "BR","MX","AR","CO","CL","PE","EC","UY","CR","PA","DO","GT","PY","BO","VE","SV","HN","NI","CU"
)
$doneFile = "world-done.txt"
$done = if (Test-Path $doneFile) { @(Get-Content $doneFile | ForEach-Object { $_.Trim() }) } else { @() }
$todo = @($Countries | Where-Object { ($done -notcontains $_) -or -not (Test-Path "data/world/hospitals/$_.json") })
Write-Host "World batch: $($todo.Count) countries to do ($($done.Count) done already): $($todo -join ', ')"
foreach ($cc in $todo) {
  Write-Host ""
  Write-Host "=============================== $cc ==============================="
  & (Join-Path $PSScriptRoot "usa.ps1") $cc
  Add-Content $doneFile $cc
  & node scripts/world/funnel.mjs --country $cc 2>&1
}
Write-Host ""
Write-Host "World batch done. Next: node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv --prefill-new"
