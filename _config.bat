@echo off
:: ============================================================================
:: Common config for start.bat / stop.bat / restart.bat  (call-ed, do NOT run directly)
::
:: Single source of truth for HOST/PORT is .env (VAC_WEB_HOST / VAC_WEB_PORT).
:: Falls back to 127.0.0.1:18619 if .env is missing or unset.
:: ============================================================================

:: Project dir (folder containing this file). %~dp0 ends with a backslash.
set "PROJECT_DIR=%~dp0"
if "%PROJECT_DIR:~-1%"=="\" set "PROJECT_DIR=%PROJECT_DIR:~0,-1%"

:: ---- Defaults ----
set "PORT=18619"
set "HOST=127.0.0.1"

:: ---- Read from .env ----
if exist "%PROJECT_DIR%\.env" (
    for /f "usebackq eol=# tokens=1,* delims==" %%A in ("%PROJECT_DIR%\.env") do (
        if /i "%%A"=="VAC_WEB_PORT" if not "%%B"=="" set "PORT=%%B"
        if /i "%%A"=="VAC_WEB_HOST" if not "%%B"=="" set "HOST=%%B"
    )
)

:: Trim surrounding spaces and optional quotes
set "PORT=%PORT:"=%"
set "HOST=%HOST:"=%"
for /f "tokens=* delims= " %%V in ("%PORT%") do set "PORT=%%V"
for /f "tokens=* delims= " %%V in ("%HOST%") do set "HOST=%%V"

if "%PORT%"=="" set "PORT=18619"
if "%HOST%"=="" set "HOST=127.0.0.1"

:: URL shown in the start.bat banner.
set "DISPLAY_HOST=%HOST%"
if "%DISPLAY_HOST%"=="0.0.0.0" set "DISPLAY_HOST=127.0.0.1"
set "URL=http://%DISPLAY_HOST%:%PORT%/"
