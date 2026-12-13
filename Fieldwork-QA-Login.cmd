@echo off
setlocal
cd /d "%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -STA -File ".\qa-portal\login-form.ps1"
if errorlevel 1 (
  echo Could not open the local QA login window. Do not send credential files.
  pause
)
endlocal
