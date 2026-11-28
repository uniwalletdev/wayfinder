@echo off
REM Runs every European country, one at a time (see scripts\world\europe.ps1).
REM Safe to stop and start again: finished countries are skipped.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\europe.ps1
pause
