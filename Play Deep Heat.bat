@echo off
rem Starts the local game server and opens Deep Heat in its own window.
rem Close the "Deep Heat server" window to stop the server.
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
  start "Deep Heat server" /min python serve.py
) else (
  start "Deep Heat server" /min py serve.py
)
timeout /t 2 /nobreak >nul

set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if exist "%EDGE%" (
  start "" "%EDGE%" --app=http://localhost:8766 --start-maximized
) else (
  start "" http://localhost:8766
)
