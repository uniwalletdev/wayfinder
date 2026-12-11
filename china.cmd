@echo off
REM China, Hong Kong, Taiwan and Macau, one at a time, through the full map
REM search (scripts\world\china.ps1), with Chinese map words and Chinese OCR.
REM Safe to stop and start again: finished countries are skipped and the one
REM it was on carries on where it stopped.
REM Not at the same time as europe.cmd, ukusa.cmd, usa.cmd or harvest.cmd.
cd /d "%~dp0"
git pull origin claude/admiring-clarke-ks9jhf
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\china.ps1
pause
