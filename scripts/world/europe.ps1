# Every European country, one at a time, each through the same unattended run
# as overnight.cmd (hospital lists, PDF maps, the document list, the extra-maps
# step). Nothing is published. A country that finishes is written to
# europe-done.txt and skipped next time, so stopping and starting again picks up
# at the next country (a country cut off part-way is redone).
# Start it with europe.cmd. The UK (NHS), the US, Canada, Australia, Ireland and
# New Zealand are not in the list: they have their own runs.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
# Largest first, so the countries most likely to have maps come early.
$Europe = @("DE","FR","IT","ES","NL","BE","AT","CH","SE","NO","DK","FI","PL","CZ","PT","GR","HU","RO","SK","SI","HR",
            "BG","RS","BA","ME","MK","AL","LT","LV","EE","LU","MT","CY","IS","UA","MD","BY","AD","LI","MC","SM")
$done = if (Test-Path "europe-done.txt") { @(Get-Content "europe-done.txt" | ForEach-Object { $_.Trim() }) } else { @() }
$todo = @($Europe | Where-Object { $done -notcontains $_ })
Write-Host "Europe: $($todo.Count) countries to do ($($done.Count) done already): $($todo -join ', ')"
foreach ($cc in $todo) {
  Write-Host ""
  Write-Host "=============================== $cc ==============================="
  & (Join-Path $PSScriptRoot "overnight.ps1") $cc
  Add-Content "europe-done.txt" $cc
  & node scripts/world/summary.mjs | Select-String -Pattern "=== $cc ===" -Context 0,5
}
Write-Host ""
Write-Host "Europe done. Next: node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv"
