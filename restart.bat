@echo off
setlocal
chcp 65001 >nul

:: ============================================================================
:: restart.bat - Stop the running VAC Mobile Web Server, then start it again.
::
:: Equivalent to running stop.bat followed by start.bat. Uses the same port
:: detection as the other scripts (see _config.bat / stop.bat).
:: ============================================================================

echo.
echo ============================================================
echo   VAC Mobile Web Server - restart
echo ============================================================
echo.

call "%~dp0stop.bat"
echo.
call "%~dp0start.bat"

endlocal
