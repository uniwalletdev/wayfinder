@echo off
REM Every European country, one at a time, through the full map search
REM (scripts\world\europe.ps1). Safe to stop and start again: finished
REM countries are skipped and the one it was on carries on where it stopped.
REM Not at the same time as ukusa.cmd, usa.cmd or harvest.cmd.
cd /d "%~dp0"
git pull origin claude/admiring-clarke-ks9jhf
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\europe.ps1
pause
