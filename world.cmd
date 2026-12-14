@echo off
REM The next big batch: South and South-East Asia, the Gulf, the Caribbean and
REM Latin America, one country at a time (scripts\world\world.ps1). Safe to
REM stop and start again: finished countries are skipped and the one it was on
REM carries on where it stopped. Not at the same time as another run.
cd /d "%~dp0"
git pull origin claude/admiring-clarke-ks9jhf
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\world.ps1
pause
