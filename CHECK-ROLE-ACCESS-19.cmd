@echo off
setlocal
cd /d "%~dp0"
node tools\check-role-access.mjs
set EXIT_CODE=%ERRORLEVEL%
echo.
pause
exit /b %EXIT_CODE%
