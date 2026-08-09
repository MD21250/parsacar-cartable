@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title Parsacar Cartable Release 19.1.1 - Production Repair

set "PROJECT_DIR=%~dp0"
cd /d "%PROJECT_DIR%"

set "CONFIG=wrangler.release.jsonc"
set "DATABASE=parsacar-cartable-db"
set "WORKER_URL=https://parsacar-cartable.pejmanaghmian.workers.dev"
set "REPAIR_MIGRATION=0019_repair_structured_business_forms.sql"
set "WRANGLER_LOG_PATH=%CD%\.deploy-runtime\wrangler.log"
set "NPM_CONFIG_CACHE=%CD%\.deploy-runtime\npm-cache"
set "NPM_CONFIG_UPDATE_NOTIFIER=false"

echo ============================================================
echo  Parsacar Cartable Release 19.1.1 - Safe Production Repair
echo ============================================================
echo.
echo This program will:
echo   1. Prepare only the small pinned Cloudflare deployment tool.
echo   2. Sign in to Cloudflare if needed.
echo   3. Back up the complete production D1 database.
echo   4. Build and test the dashboard and forms fixes.
echo   5. Apply only the additive Release 19.1 forms repair.
echo   6. Deploy to the existing production Worker.
echo   7. Optionally configure Push notification server keys.
echo.

if not exist "package.json" goto :WRONG_FOLDER
if not exist "%CONFIG%" goto :WRONG_FOLDER
if not exist "drizzle\%REPAIR_MIGRATION%" goto :WRONG_FOLDER
if not exist "src\worker-v18.js" goto :WRONG_FOLDER
if not exist "SETUP-PUSH-19-1.cmd" goto :WRONG_FOLDER
if not exist "RELEASE-19-1-SHA256SUMS" goto :WRONG_FOLDER
if not exist "tools\verify-release-19-1-package.mjs" goto :WRONG_FOLDER

where node.exe >nul 2>&1
if errorlevel 1 goto :NODE_MISSING
where npm.cmd >nul 2>&1
if errorlevel 1 goto :NODE_MISSING
where powershell.exe >nul 2>&1
if errorlevel 1 goto :POWERSHELL_MISSING

for /f "delims=" %%V in ('node -p "process.versions.node.split('.')[0]"') do set "NODE_MAJOR=%%V"
if not defined NODE_MAJOR goto :NODE_MISSING
if %NODE_MAJOR% LSS 22 goto :NODE_TOO_OLD

for /f "delims=" %%T in ('powershell.exe -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmmss"') do set "STAMP=%%T"
if not defined STAMP goto :FAIL
set "BACKUP_DIR=backups"
if not exist "%BACKUP_DIR%" mkdir "%BACKUP_DIR%"
if errorlevel 1 goto :FAIL
if not exist ".deploy-runtime" mkdir ".deploy-runtime"
if errorlevel 1 goto :FAIL

echo.
echo [1/9] Preparing the lightweight Cloudflare deployment tool...
call :ENSURE_WRANGLER
if errorlevel 1 goto :DEPENDENCY_FAILED

echo.
echo [2/9] Checking Cloudflare authentication...
set "AUTH_FILE=%TEMP%\parsacar-wrangler-auth-%RANDOM%-%STAMP%.txt"
call "%WRANGLER%" whoami >"%AUTH_FILE%" 2>&1
if errorlevel 1 goto :LOGIN_REQUIRED
findstr /I /C:"not authenticated" "%AUTH_FILE%" >nul
if not errorlevel 1 goto :LOGIN_REQUIRED
type "%AUTH_FILE%"
goto :AUTHENTICATED

:LOGIN_REQUIRED
type "%AUTH_FILE%"
echo.
echo Cloudflare login is required. Complete authorization in the browser.
call "%WRANGLER%" login
if errorlevel 1 goto :AUTH_FAILED
call "%WRANGLER%" whoami >"%AUTH_FILE%" 2>&1
if errorlevel 1 goto :AUTH_FAILED
findstr /I /C:"not authenticated" "%AUTH_FILE%" >nul
if not errorlevel 1 goto :AUTH_FAILED
type "%AUTH_FILE%"

:AUTHENTICATED
del /q "%AUTH_FILE%" >nul 2>&1
echo.
echo [3/9] Checking the production D1 target...
call "%WRANGLER%" d1 info "%DATABASE%" --config "%CONFIG%"
if errorlevel 1 goto :FAIL

set "BACKUP_FILE=%BACKUP_DIR%\parsacar-before-release19-1-%STAMP%.sql"
echo.
echo [4/9] Exporting a complete production D1 backup...
call "%WRANGLER%" d1 export "%DATABASE%" --remote --skip-confirmation --output "%BACKUP_FILE%" --config "%CONFIG%"
if errorlevel 1 goto :FAIL
if not exist "%BACKUP_FILE%" goto :BACKUP_FAILED
for %%A in ("%BACKUP_FILE%") do if %%~zA LSS 1000 goto :BACKUP_FAILED
echo Backup created: %BACKUP_FILE%

echo.
echo [5/9] Verifying the signed prebuilt production assets...
call node tools\verify-release-19-1-package.mjs
if errorlevel 1 goto :PACKAGE_FAILED
if not exist "dist\client\manager-v18.html" goto :BUILD_FAILED
if not exist "dist\client\forms-v18.html" goto :BUILD_FAILED
if not exist "dist\server\index.js" goto :BUILD_FAILED

echo.
echo [6/9] Running syntax and regression checks...
call node --check src\worker-v18.js
if errorlevel 1 goto :FAIL
call node --check public\manager-v18.js
if errorlevel 1 goto :FAIL
call node --check public\notifications-v18.js
if errorlevel 1 goto :FAIL
call node --check tools\setup-push-19-1.mjs
if errorlevel 1 goto :FAIL
call node --check tools\verify-release-19-1-package.mjs
if errorlevel 1 goto :FAIL
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$files = Get-ChildItem -LiteralPath '.\tests' -Filter '*.test.mjs' | Sort-Object Name | ForEach-Object { $_.FullName }; if (-not $files) { Write-Error 'No test files were found.'; exit 2 }; node --test $files; exit $LASTEXITCODE"
if errorlevel 1 goto :FAIL
call node tools\check-release18-static.mjs
if errorlevel 1 goto :FAIL

echo.
echo [7/9] Validating the Worker package without publishing...
call "%WRANGLER%" deploy --dry-run --keep-vars --config "%CONFIG%"
if errorlevel 1 goto :FAIL

set "PREFLIGHT=%BACKUP_DIR%\release19-1-preflight-%STAMP%.json"
set "PREFLIGHT_ABS=%CD%\%PREFLIGHT%"
echo.
echo [8/9] Verifying the production schema prerequisites...
call "%WRANGLER%" d1 execute "%DATABASE%" --remote --json --command "SELECT CASE WHEN (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN ('daily_reports','inventory_items','inventory_movements','vehicle_intakes','people','vehicles'))=6 AND (SELECT COUNT(*) FROM pragma_table_info('daily_reports') WHERE name IN ('id','reporter','vehicle_id','raw_text','report_date','status','created_at','updated_at'))=8 AND (SELECT COUNT(*) FROM pragma_table_info('inventory_items') WHERE name IN ('id','name','unit'))=3 AND (SELECT COUNT(*) FROM pragma_table_info('inventory_movements') WHERE name IN ('id','item_id','vehicle_id','movement_type','quantity','performed_by','note','created_at'))=8 AND (SELECT COUNT(*) FROM pragma_table_info('vehicle_intakes') WHERE name IN ('id','vehicle_id','seller_name','registration_document','vehicle_card','insurance_document','jack','wheel_wrench','jack_rod','spare_tire','notes','readiness_status','created_by','created_at','updated_at'))=15 AND (SELECT COUNT(*) FROM pragma_table_info('people') WHERE name IN ('id','full_name'))=2 THEN 1 ELSE 0 END AS repair_ready;" --config "%CONFIG%" >"%PREFLIGHT%"
if errorlevel 1 goto :PREFLIGHT_FAILED
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$data = Get-Content -Raw -LiteralPath $env:PREFLIGHT_ABS | ConvertFrom-Json; $rows = @(); foreach ($item in @($data)) { if ($item.results) { $rows += @($item.results) } }; if (-not ($rows | Where-Object { [int]$_.repair_ready -eq 1 })) { exit 43 }"
if errorlevel 1 goto :PREFLIGHT_FAILED

echo.
echo The backup, build, tests and D1 preflight all succeeded.
echo Target Worker: %WORKER_URL%
choice /C YN /N /M "Apply the additive forms repair and deploy Release 19.1? [Y/N]: "
if errorlevel 2 goto :CANCELLED

echo.
echo Applying only %REPAIR_MIGRATION%...
call "%WRANGLER%" d1 execute "%DATABASE%" --remote --yes --file "drizzle\%REPAIR_MIGRATION%" --config "%CONFIG%"
if errorlevel 1 goto :FAIL

set "SCHEMA_CHECK=%BACKUP_DIR%\release19-1-schema-check-%STAMP%.json"
set "SCHEMA_CHECK_ABS=%CD%\%SCHEMA_CHECK%"
call "%WRANGLER%" d1 execute "%DATABASE%" --remote --json --command "SELECT CASE WHEN (SELECT COUNT(*) FROM pragma_table_info('business_forms') WHERE name IN ('id','form_type','entry_date','vehicle_id','title','payload_json','status','source_type','created_by_user_id','created_by','created_at','updated_at'))=12 AND (SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name IN ('business_forms_type_date_idx','business_forms_vehicle_idx','business_forms_creator_idx'))=3 THEN 1 ELSE 0 END AS forms_ready;" --config "%CONFIG%" >"%SCHEMA_CHECK%"
if errorlevel 1 goto :FAIL
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$data = Get-Content -Raw -LiteralPath $env:SCHEMA_CHECK_ABS | ConvertFrom-Json; $rows = @(); foreach ($item in @($data)) { if ($item.results) { $rows += @($item.results) } }; if (-not ($rows | Where-Object { [int]$_.forms_ready -eq 1 })) { exit 44 }"
if errorlevel 1 goto :FAIL

echo.
echo [9/9] Publishing Release 19.1.1 to the existing Worker...
call "%WRANGLER%" deploy --keep-vars --message "Parsacar Cartable Release 19.1.1 - %STAMP%" --config "%CONFIG%"
if errorlevel 1 goto :DEPLOY_FAILED

echo.
echo Checking the public Worker URL...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "for ($attempt = 1; $attempt -le 6; $attempt++) { try { $response = Invoke-WebRequest -UseBasicParsing -Uri $env:WORKER_URL -MaximumRedirection 5 -TimeoutSec 20; if ([int]$response.StatusCode -ge 200 -and [int]$response.StatusCode -lt 400) { Write-Host ('Worker responded with HTTP ' + [int]$response.StatusCode); exit 0 } } catch { Write-Host ('Attempt ' + $attempt + ' is not healthy yet.') }; Start-Sleep -Seconds 5 }; exit 1"
if errorlevel 1 goto :VERIFY_WARNING

echo.
echo ============================================================
echo  SUCCESS - Release 19.1.1 is online.
echo  Forms repair and compact dashboard are deployed.
echo  %WORKER_URL%
echo  D1 backup: %BACKUP_FILE%
echo ============================================================
echo.
choice /C YN /N /M "Configure Push notification server keys now? [Y/N]: "
if errorlevel 2 goto :DONE
call "SETUP-PUSH-19-1.cmd"

:DONE
echo.
echo Reload the site with Ctrl+F5 and test Forms and Notifications.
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
  echo Preparing Wrangler 4.92.0 - attempt %%R of 3...
  call npm install --prefix ".deploy-tools" --no-save --package-lock=false --no-audit --no-fund --prefer-offline wrangler@4.92.0
  if not errorlevel 1 if exist "%WRANGLER%" (
    call "%WRANGLER%" --version >nul 2>&1
    if not errorlevel 1 exit /b 0
  )
  if %%R LSS 3 timeout /t 5 /nobreak >nul
)
exit /b 1

:WRONG_FOLDER
echo ERROR: Run this file from the extracted Release 19.1 project folder.
goto :FAIL

:NODE_MISSING
echo ERROR: Node.js 22 or newer is not installed.
goto :FAIL

:NODE_TOO_OLD
echo ERROR: Node.js 22 or newer is required. Installed major: %NODE_MAJOR%
goto :FAIL

:POWERSHELL_MISSING
echo ERROR: Windows PowerShell is required.
goto :FAIL

:DEPENDENCY_FAILED
echo ERROR: The small Cloudflare deployment tool could not be prepared after three attempts.
echo Check the internet connection, close other command windows, and run this file again.
goto :FAIL

:AUTH_FAILED
echo ERROR: Cloudflare authentication did not complete.
goto :FAIL

:BACKUP_FAILED
echo ERROR: A complete D1 backup was not created. Nothing was changed.
goto :FAIL

:PACKAGE_FAILED
echo ERROR: The prebuilt Release 19.1 files failed integrity verification.
echo Extract a fresh copy of the ZIP and run it again.
goto :FAIL

:BUILD_FAILED
echo ERROR: The prebuilt production package is missing required files.
goto :FAIL

:PREFLIGHT_FAILED
echo ERROR: Production D1 is missing a prerequisite required by the safe forms repair.
echo Nothing was migrated or deployed. Keep the backup for review.
goto :FAIL

:DEPLOY_FAILED
echo ERROR: Worker deployment failed after the additive forms repair.
echo The D1 backup remains at: %BACKUP_FILE%
goto :FAIL

:VERIFY_WARNING
echo WARNING: Cloudflare accepted the deployment, but this computer could not verify the URL.
echo Open manually: %WORKER_URL%
echo D1 backup: %BACKUP_FILE%
pause
exit /b 2

:CANCELLED
echo Cancelled. No migration or deployment was performed.
echo D1 backup: %BACKUP_FILE%
pause
exit /b 3

:FAIL
echo.
echo Repair stopped. Read the error above; do not delete the backups folder.
pause
exit /b 1
