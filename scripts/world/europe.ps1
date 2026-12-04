# Every European country, one at a time, each through the full unattended run
# that usa.cmd / harvest.cmd do (scripts/world/usa.ps1): the hospital list,
# more websites from Wikidata, the website search, the retry, the real-browser
# search, the Internet Archive's saved copies, the shared-website reading, the
# build and the review list. Nothing is published.
# A country that finishes is written to europe-full-done.txt and skipped next
# time, so stopping and starting again picks up at the next country (a country
# cut off part-way carries on where it stopped: every stage resumes).
# Start it with europe.cmd. The UK (uk.cmd), the US, Canada, Australia, Ireland
# and New Zealand have their own runs.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
# Largest first, so the countries most likely to have maps come early.
$Europe = @("DE","FR","IT","ES","NL","BE","AT","CH","SE","NO","DK","FI","PL","CZ","PT","GR","HU","RO","SK","SI","HR",
            "BG","RS","BA","ME","MK","AL","LT","LV","EE","LU","MT","CY","IS","UA","MD","BY","AD","LI","MC","SM")
$doneFile = "europe-full-done.txt"
$done = if (Test-Path $doneFile) { @(Get-Content $doneFile | ForEach-Object { $_.Trim() }) } else { @() }
$todo = @($Europe | Where-Object { $done -notcontains $_ })
Write-Host "Europe: $($todo.Count) countries to do ($($done.Count) done already): $($todo -join ', ')"
foreach ($cc in $todo) {
  Write-Host ""
  Write-Host "=============================== $cc ==============================="
  & (Join-Path $PSScriptRoot "usa.ps1") $cc
  Add-Content $doneFile $cc
  & node scripts/world/funnel.mjs --country $cc 2>&1
}
Write-Host ""
Write-Host "Europe done. Next: node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv --prefill-new"
