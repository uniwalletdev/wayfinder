# China, then Hong Kong, Macau and Taiwan, one at a time, each through the full
# unattended run (scripts/world/usa.ps1): the hospital list, more websites from
# Wikidata, the website search, the retry, the real-browser search, the
# Internet Archive's saved copies, the build and the review list. Nothing is
# published.
# Chinese is set up for it: the search knows the Chinese words for a hospital
# map (campus plan, floor directory, signage map, directions...), labels in
# Chinese are kept,
# and picture maps are read with Chinese OCR (simplified for China, traditional
# for Hong Kong, Macau and Taiwan).
# A country that finishes is written to china-done.txt and skipped next time;
# stopping and starting again carries on where it stopped.
# Start it with china.cmd.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$Countries = [ordered]@{ "CN" = "chi_sim+eng"; "HK" = "chi_tra+eng"; "TW" = "chi_tra+eng"; "MO" = "chi_tra+eng" }
$doneFile = "china-done.txt"
$done = if (Test-Path $doneFile) { @(Get-Content $doneFile | ForEach-Object { $_.Trim() }) } else { @() }
$todo = @($Countries.Keys | Where-Object { $done -notcontains $_ })
Write-Host "China and neighbours: $($todo.Count) to do ($($done.Count) done already): $($todo -join ', ')"
foreach ($cc in $todo) {
  Write-Host ""
  Write-Host "=============================== $cc ==============================="
  $env:OCR_LANGS = $Countries[$cc]
  & (Join-Path $PSScriptRoot "usa.ps1") $cc
  Add-Content $doneFile $cc
  & node scripts/world/funnel.mjs --country $cc 2>&1
}
Remove-Item Env:OCR_LANGS -ErrorAction SilentlyContinue
Write-Host ""
Write-Host "China done. Next: node scripts/world/publish-site-plans.mjs --review-csv maps-review.csv --prefill-new"
