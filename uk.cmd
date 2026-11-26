@echo off
REM UK (NHS) map search: PDFs and pictures from every trust website, then
REM builds the venues. Safe to stop and start again: it continues.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\nhs\uk.ps1
pause
