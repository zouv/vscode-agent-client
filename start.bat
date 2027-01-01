@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul
title VAC Mobile Web Server

:: ============================================================================
:: start.bat - Launch VAC Mobile Web Server in the foreground (with logs)
::
:: Usage:
::   Double-click this file, or run start.bat in a cmd window.
::
:: Stop with Ctrl+C, close the window, or run stop.bat from another shell.
:: ============================================================================

call "%~dp0_config.bat"

echo.
echo ============================================================
echo   VAC Mobile Web Server
echo ============================================================
echo   Project : %PROJECT_DIR%
echo   Listen  : http://%HOST%:%PORT%/
echo ============================================================
echo.

:: ---- Pre-flight 1: node & npm available ----
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] node not found. Install Node.js ^>= 22.13 first: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

where npm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] npm not found. Install Node.js with npm first.
    echo.
    pause
    exit /b 1
)

:: ---- Pre-flight 2: dependencies installed ----
if not exist "%PROJECT_DIR%\node_modules" (
    echo [WARN] node_modules not found. Running npm install ...
    echo.
    pushd "%PROJECT_DIR%"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
    popd
    echo.
)

if exist "%PROJECT_DIR%\web\package.json" if not exist "%PROJECT_DIR%\web\node_modules" (
    echo [WARN] web\node_modules not found. Running npm install in web\ ...
    echo.
    pushd "%PROJECT_DIR%\web"
    call npm install
    if errorlevel 1 (
        popd
        echo [ERROR] web npm install failed.
        pause
        exit /b 1
    )
    popd
    echo.
)

:: ---- Pre-flight 3: .env exists ----
if not exist "%PROJECT_DIR%\.env" (
    if exist "%PROJECT_DIR%\.env.example" (
        echo [WARN] .env not found. Generating one from .env.example.
        copy "%PROJECT_DIR%\.env.example" "%PROJECT_DIR%\.env" >nul
        echo        .env created - defaults are usually fine ^(port 18619^).
        echo.
        call "%~dp0_config.bat"
    )
)

:: ---- Pre-flight 4: web bundle built ----
set "NEED_BUILD=0"
if not exist "%PROJECT_DIR%\dist\web\server.js" set "NEED_BUILD=1"
if not exist "%PROJECT_DIR%\dist\web\public\index.html" set "NEED_BUILD=1"
if "%NEED_BUILD%"=="1" (
    echo [WARN] Web build output missing. Running npm run web:build ...
    echo.
    pushd "%PROJECT_DIR%"
    call npm run web:build
    if errorlevel 1 (
        popd
        echo [ERROR] npm run web:build failed.
        pause
        exit /b 1
    )
    popd
    echo.
)

:: ---- Pre-flight 5: port not in use ----
set "FOUND_PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":%PORT% .*LISTENING"') do (
    set "FOUND_PID=%%P"
    goto :_port_check_done
)
:_port_check_done

if defined FOUND_PID (
    echo [ERROR] Port %PORT% already in use by PID %FOUND_PID%.
    echo.
    echo Run stop.bat first, or change VAC_WEB_PORT in .env.
    echo.
    pause
    exit /b 1
)

:: ---- Launch ----
echo Starting VAC Mobile Web Server. Press Ctrl+C to stop.
echo.

cd /d "%PROJECT_DIR%"
node dist\web\server.js

echo.
echo VAC Mobile Web Server stopped.
endlocal
