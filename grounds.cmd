@echo off
REM Site maps of hospital grounds from OpenStreetMap, every country, put in the
REM app as they are built (scripts\world\grounds.ps1). Safe to stop and start
REM again. Not at the same time as another run.
cd /d "%~dp0"
git pull origin claude/admiring-clarke-ks9jhf
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\grounds.ps1
pause
