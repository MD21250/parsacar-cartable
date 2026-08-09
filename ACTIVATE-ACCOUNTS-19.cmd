@echo off
setlocal
cd /d "%~dp0"
node tools\activate-employee-accounts.mjs
set EXIT_CODE=%ERRORLEVEL%
echo.
if not "%EXIT_CODE%"=="0" echo Activation failed. No plaintext password was saved.
pause
exit /b %EXIT_CODE%
