@echo off
REM The UK, then the USA: every hospital map, overnight. Double-click it, or
REM run ukusa.cmd from the wayfinder folder. One after the other, never side by
REM side (both write data\world\plan-candidates.json). Safe to stop and start
REM again: it carries on where it stopped. Logs: uk-log.txt, usa-log.txt.
cd /d "%~dp0"
git pull origin claude/admiring-clarke-ks9jhf
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\nhs\uk.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\usa.ps1
echo.
echo Finished: the UK and the USA. Results so far:
node scripts\world\funnel.mjs --country US
node scripts\world\funnel.mjs --country GB
node scripts\world\publish-site-plans.mjs --review-csv maps-review.csv
pause
