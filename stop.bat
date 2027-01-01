@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul

:: ============================================================================
:: stop.bat - Stop whatever is LISTENING on VAC_WEB_PORT (idempotent)
::
:: Strategy:
::   1. Clean up .runtime\web.pid / .runtime\web.port if present
::   2. Find PIDs LISTENING on the configured port via netstat -ano
::   3. taskkill /F /PID for each one
::
:: Safe even if nothing is running; won't touch unrelated Node processes.
:: ============================================================================

call "%~dp0_config.bat"

echo.
echo Stopping VAC Mobile Web Server ^(port %PORT%^) ...

if exist "%PROJECT_DIR%\.runtime\web.pid" del /f /q "%PROJECT_DIR%\.runtime\web.pid" >nul 2>&1
if exist "%PROJECT_DIR%\.runtime\web.port" del /f /q "%PROJECT_DIR%\.runtime\web.port" >nul 2>&1

set "FOUND_ANY=0"
set "KILLED_ANY=0"

for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":%PORT% .*LISTENING"') do (
    set "PID=%%P"
    if not "!PID!"=="0" (
        set "FOUND_ANY=1"
        echo   ^> killing PID !PID! ...
        taskkill /F /PID !PID! >nul 2>&1
        if errorlevel 1 (
            echo     [WARN] taskkill failed for PID !PID! ^(maybe already gone^)
        ) else (
            set "KILLED_ANY=1"
        )
    )
)

if "%FOUND_ANY%"=="0" (
    echo Nothing was listening on port %PORT%. Already stopped.
    endlocal
    exit /b 0
)

if "%KILLED_ANY%"=="1" (
    echo Done.
)

endlocal
