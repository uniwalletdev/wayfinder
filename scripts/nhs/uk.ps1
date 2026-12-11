# Every UK hospital: the NHS trusts' maps (part 1), then the hospitals the NHS
# register does not list, private and independent ones, NHS Scotland and
# Northern Ireland (part 2). PDFs and pictures (JPEG, PNG, GIF, WebP), scanned
# PDFs read with OCR. Unattended and resumable: start it again and it carries on.
#   0. installs the OCR reader for picture maps on this computer (once)
#   1. NHS register (ODS)
#   2. searches every trust website for map documents and pictures
#   3. has another go at the sites that failed
#   4. approves the maps on each trust's own website, PDFs and pictures
#   5. downloads, reads and places them, and builds the venues (nhs:ingest)
#   6. the other UK hospitals: list from OpenStreetMap, minus the NHS register's,
#      then the same search and build as every other country
# Nothing goes live: the changed files stay on this computer until they are
# committed and merged. Log: uk-log.txt.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$log = "uk-log.txt"
# The log can be busy for a moment (open in another window, or still closing
# after a stage): try again briefly, and never stop the run over it.
function Log($m) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $m"; Write-Host $line
  for ($t = 0; $t -lt 5; $t++) { try { Add-Content $log $line -ErrorAction Stop; return } catch { Start-Sleep -Milliseconds 500 } }
}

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

Log "=== start: UK (NHS), hospital maps as PDFs and pictures ==="
# The OCR reader for picture maps and the real browser for sites that refuse
# plain requests, installed together: npm removes "--no-save" packages it was
# not asked for in the same command.
& node -e "require.resolve('tesseract.js');['eng','chi_sim','chi_tra'].forEach(l=>require.resolve('@tesseract.js-data/'+l+'/package.json'));require.resolve('playwright')" 2>$null
if ($LASTEXITCODE -ne 0) {
  Log "[0] installing the OCR reader and the real browser"
  & npm install --no-save tesseract.js@6.0.1 "@tesseract.js-data/eng@1.0.0" "@tesseract.js-data/chi_sim@1.0.0" "@tesseract.js-data/chi_tra@1.0.0" playwright@1.49.1 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
}
& npx playwright install chromium 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
# The register with each site's trust, its postcode's position and its
# building outline (the same as npm run nhs:refresh): drafting places a map at
# the right one of its trust's hospitals from these, and gets nowhere without.
Stage "1a NHS register"                3  @("scripts/nhs/fetch-ods.mjs", "--with-parents") | Out-Null
Stage "1b positions (postcodes)"       3  @("scripts/nhs/geocode.mjs") | Out-Null
# Outlines only size the maps (the scale falls back to an estimate without
# them), and Overpass is a free service that rate-limits long runs: one try,
# and none at all when the outlines are less than a week old.
$outlines = "data/footprints.geojson"
if ((Test-Path $outlines) -and ((Get-Date) - (Get-Item $outlines).LastWriteTime).TotalDays -lt 7) {
  Log "[1c building outlines (OSM)] kept: fetched less than a week ago"
} else {
  Stage "1c building outlines (OSM)"   1  @("scripts/nhs/fetch-osm.mjs") | Out-Null
}
Stage "1d maps the UK search found on trust websites" 1 @("scripts/world/uk-nhs-handover.mjs") | Out-Null
Stage "2 search trust websites"        20 @("scripts/nhs/discover-plans.mjs") | Out-Null
Stage "3 retry the sites that failed"  5  @("scripts/nhs/discover-plans.mjs", "--retry-failed") | Out-Null
Stage "4a sites"                       2  @("scripts/nhs/build-sites.mjs") | Out-Null
Stage "4a2 maps added by hand (maps-to-add)" 1 @("scripts/maps/add-local-maps.mjs") | Out-Null
Stage "4b approve PDFs and pictures"   2  @("scripts/nhs/approve-plans.mjs", "--images", "--include-medium") | Out-Null
Stage "5a download"                    2  @("scripts/nhs/fetch-plans.mjs") | Out-Null
Stage "5b read and place"              2  @("scripts/nhs/draft-sheets.mjs") | Out-Null
Stage "5c draw the plans"              2  @("scripts/maps/generate-all.mjs") | Out-Null
Stage "5d build the venues"            2  @("scripts/maps/build-venues.mjs") | Out-Null
Stage "5e registry"                    2  @("scripts/nhs/generate-registry.mjs") | Out-Null
Stage "5f catalog"                     2  @("scripts/nhs/generate-venue-catalog.mjs") | Out-Null
Stage "5g previews"                    2  @("scripts/nhs/preview-sheets.mjs") | Out-Null
Stage "5h sites again"                 2  @("scripts/nhs/build-sites.mjs") | Out-Null
Stage "5i hospital pages"              2  @("scripts/nhs/generate-venues.mjs") | Out-Null

# Part 2: the UK hospitals outside the NHS register, through the world pipeline.
Stage "6a UK hospital list (OpenStreetMap)" 3  @("scripts/world/fetch-hospitals.mjs", "--countries", "GB", "--skip", "none", "--reuse-days", "7") | Out-Null
Stage "6b keep the ones not in the app"   2  @("scripts/world/uk-non-nhs.mjs") | Out-Null
Stage "6b1 maps added by hand (maps-to-add)" 1 @("scripts/maps/add-local-maps.mjs") | Out-Null
Stage "6b2 more hospital websites (Wikidata, hospital groups)" 3 @("scripts/world/add-websites.mjs", "--countries", "GB") | Out-Null
Stage "6c search their websites"          20 @("scripts/world/discover-plans.mjs", "--countries", "GB") | Out-Null
Stage "6d retry the sites that failed"    5  @("scripts/world/discover-plans.mjs", "--countries", "GB", "--retry-failed") | Out-Null
Stage "6d2 real-browser search of the sites that refused" 3 @("scripts/world/browser-crawl.mjs", "--countries", "GB") | Out-Null
Stage "6d3 saved copies from the Internet Archive" 3 @("scripts/world/wayback-maps.mjs", "--countries", "GB") | Out-Null
Stage "6e read maps on shared websites"   3  @("scripts/world/attribute-shared.mjs", "--countries", "GB") | Out-Null
Stage "6e2 hand trust-website maps to the NHS" 1 @("scripts/world/uk-nhs-handover.mjs") | Out-Null
Stage "6f build maps"                     3  @("scripts/world/site-plans/more-maps.mjs", "--countries", "GB") | Out-Null

$sheets = (& node -e "console.log(require('./data/mapped-sites.json').sheets.length)")
$others = (& node -e "try{console.log(require('./data/world/hospitals/GB.json').hospitals.length)}catch{console.log(0)}")
$built = @(Get-ChildItem "public/world/venues" -Filter "osm-gb-*.json" -ErrorAction SilentlyContinue).Count
Log "=== all done. NHS map sheets: $sheets (data/mapped-sites.json). Other UK hospitals: $others, maps built for $built. Nothing is live yet. Log: uk-log.txt ==="
[Win.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
