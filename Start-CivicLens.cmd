@echo off
setlocal
cd /d "%~dp0"
echo CivicLens runs locally at http://127.0.0.1:5173
echo Leave this window open while using the app. Press Ctrl+C to stop.
if not exist "node_modules\leaflet.markercluster" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
call npm.cmd start
if not errorlevel 1 exit /b 0
:failed
echo If the port is already in use, open http://127.0.0.1:5173 in your browser.
pause
exit /b 1
