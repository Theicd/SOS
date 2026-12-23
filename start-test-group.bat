@echo off
chcp 65001 >nul
title SOS - Test Group Server
cd /d "%~dp0"

set PORT=8081
set URL=http://127.0.0.1:%PORT%/open-group.html

echo.
echo  ========================================
echo   SOS - TEST GROUP (separate from SOS010)
echo  ========================================
echo.
echo   Folder: %CD%
echo   URL:    %URL%
echo.
echo   To stop: close this window or Ctrl+C
echo  ========================================
echo.

where python >nul 2>&1
if %ERRORLEVEL%==0 (
  set PY=python
  goto :start
)

where py >nul 2>&1
if %ERRORLEVEL%==0 (
  set PY=py -3
  goto :start
)

echo [ERROR] Python was not found.
echo Install from https://www.python.org/downloads/
echo and check "Add python.exe to PATH".
echo.
pause
exit /b 1

:start
start "" "%URL%"
echo Starting Python server on port %PORT%...
echo.
%PY% serve-local.py %PORT% --group test-group
if errorlevel 1 (
  echo.
  echo [ERROR] Could not start server. Port %PORT% may be in use.
  pause
)
