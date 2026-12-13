@echo off
setlocal
cd /d "%~dp0"
call pnpm.cmd assistant:open
if errorlevel 1 pause
endlocal
