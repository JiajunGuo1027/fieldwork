@echo off
setlocal
cd /d "%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File ".\scripts\open-assistant-qa.ps1"
if errorlevel 1 pause
endlocal
