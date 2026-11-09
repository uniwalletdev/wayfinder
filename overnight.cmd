@echo off
REM Runs the whole US + Canada map search unattended. Double-click it, or run it
REM from the wayfinder folder. Safe to stop and start again: it continues.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\world\overnight.ps1
pause
