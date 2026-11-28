@echo off
REM Overnight map search for any countries: harvest.cmd CA,AU,NZ,IE
REM (usa.cmd is the same for the US). harvest.cmd ALL: every country but the UK.
REM Safe to stop and start again.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\usa.ps1 %*
pause
