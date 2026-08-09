@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title Parsacar Release 19.1.1 - Push Notification Setup

cd /d "%~dp0"
if not exist "package.json" goto :WRONG_FOLDER
if not exist "wrangler.release.jsonc" goto :WRONG_FOLDER
if not exist "tools\setup-push-19-1.mjs" goto :WRONG_FOLDER
where node.exe >nul 2>&1
if errorlevel 1 goto :NODE_MISSING
where npm.cmd >nul 2>&1
if errorlevel 1 goto :NODE_MISSING

set "WRANGLER_LOG_PATH=%CD%\.deploy-runtime\wrangler.log"
set "NPM_CONFIG_CACHE=%CD%\.deploy-runtime\npm-cache"
set "NPM_CONFIG_UPDATE_NOTIFIER=false"
if not exist ".deploy-runtime" mkdir ".deploy-runtime"
if errorlevel 1 goto :FAIL

call :ENSURE_WRANGLER
if errorlevel 1 goto :DEPENDENCY_FAILED
set "PARSACAR_WRANGLER=%WRANGLER%"

call node tools\setup-push-19-1.mjs
if errorlevel 1 goto :FAIL
echo.
echo Push setup completed. Reload the notifications page with Ctrl+F5.
pause
exit /b 0

:ENSURE_WRANGLER
if exist "node_modules\.bin\wrangler.cmd" (
  set "WRANGLER=%CD%\node_modules\.bin\wrangler.cmd"
  call "%CD%\node_modules\.bin\wrangler.cmd" --version >nul 2>&1
  if not errorlevel 1 exit /b 0
)
set "WRANGLER=%CD%\.deploy-tools\node_modules\.bin\wrangler.cmd"
for /L %%R in (1,1,3) do (
  echo Preparing the small Cloudflare deployment tool - attempt %%R of 3...
  call npm install --prefix ".deploy-tools" --no-save --package-lock=false --no-audit --no-fund --prefer-offline wrangler@4.92.0
  if not errorlevel 1 if exist "%WRANGLER%" (
    call "%WRANGLER%" --version >nul 2>&1
    if not errorlevel 1 exit /b 0
  )
  if %%R LSS 3 timeout /t 5 /nobreak >nul
)
exit /b 1

:WRONG_FOLDER
echo ERROR: Put this file next to package.json and wrangler.release.jsonc.
goto :FAIL

:NODE_MISSING
echo ERROR: Node.js 22 or newer is required.
goto :FAIL

:DEPENDENCY_FAILED
echo ERROR: The small Cloudflare deployment tool could not be prepared after three attempts.
echo Check the internet connection, close other command windows, and run this file again.
goto :FAIL

:FAIL
echo.
echo Push setup stopped. Read the error above.
pause
exit /b 1
