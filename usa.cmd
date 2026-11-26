@echo off
REM USA only: every map US hospitals publish on their own websites, PDFs and
REM pictures. Double-click it, or run usa.cmd from the wayfinder folder. Safe to
REM stop and start again: it continues where it stopped.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\usa.ps1
pause
