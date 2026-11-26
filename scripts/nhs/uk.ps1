# UK (NHS): every map the trusts publish on their own websites, as PDFs and as
# pictures (JPEG, PNG, GIF, WebP), scanned PDFs read with OCR. Unattended and
# resumable: start it again and it carries on.
#   0. installs the OCR reader for picture maps on this computer (once)
#   1. NHS register (ODS)
#   2. searches every trust website for map documents and pictures
#   3. has another go at the sites that failed
#   4. approves the maps on each trust's own website, PDFs and pictures
#   5. downloads, reads and places them, and builds the venues (nhs:ingest)
# Nothing goes live: the changed files stay on this computer until they are
# committed and merged. Log: uk-log.txt.
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..\..")
$log = "uk-log.txt"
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

Log "=== start: UK (NHS), hospital maps as PDFs and pictures ==="
& node -e "require.resolve('tesseract.js');require.resolve('@tesseract.js-data/eng/package.json')" 2>$null
if ($LASTEXITCODE -ne 0) {
  Log "[0] installing the OCR reader for picture maps"
  & npm install --no-save tesseract.js@6.0.1 "@tesseract.js-data/eng@1.0.0" 2>&1 | Tee-Object -FilePath $log -Append | Out-Null
}
Stage "1 NHS register"                 3  @("scripts/nhs/fetch-ods.mjs") | Out-Null
Stage "2 search trust websites"        20 @("scripts/nhs/discover-plans.mjs") | Out-Null
Stage "3 retry the sites that failed"  5  @("scripts/nhs/discover-plans.mjs", "--retry-failed") | Out-Null
Stage "4a sites"                       2  @("scripts/nhs/build-sites.mjs") | Out-Null
Stage "4b approve PDFs and pictures"   2  @("scripts/nhs/approve-plans.mjs", "--images") | Out-Null
Stage "5a download"                    2  @("scripts/nhs/fetch-plans.mjs") | Out-Null
Stage "5b read and place"              2  @("scripts/nhs/draft-sheets.mjs") | Out-Null
Stage "5c draw the plans"              2  @("scripts/maps/generate-all.mjs") | Out-Null
Stage "5d build the venues"            2  @("scripts/maps/build-venues.mjs") | Out-Null
Stage "5e registry"                    2  @("scripts/nhs/generate-registry.mjs") | Out-Null
Stage "5f catalog"                     2  @("scripts/nhs/generate-venue-catalog.mjs") | Out-Null
Stage "5g previews"                    2  @("scripts/nhs/preview-sheets.mjs") | Out-Null
Stage "5h sites again"                 2  @("scripts/nhs/build-sites.mjs") | Out-Null
Stage "5i hospital pages"              2  @("scripts/nhs/generate-venues.mjs") | Out-Null

$sheets = (& node -e "console.log(require('./data/mapped-sites.json').sheets.length)")
Log "=== all done. UK map sheets: $sheets (data/mapped-sites.json). Nothing is live until committed and merged. Log: uk-log.txt ==="
[Win.Power]::SetThreadExecutionState([uint32]2147483648) | Out-Null
