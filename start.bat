@echo off
setlocal
cd /d "%~dp0"
title CloneLive Launcher

where node >nul 2>nul
if errorlevel 1 (
  echo [CloneLive] Node.js 22.5+ is required. Please install Node.js first: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\tsx" (
  echo [CloneLive] Installing dependencies ^(npm install^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [CloneLive] npm install failed. Check your network and try again.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [CloneLive] Building interface ^(npm run build^)...
  call npm run build
  if errorlevel 1 (
    echo [CloneLive] Build failed.
    pause
    exit /b 1
  )
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 (
  echo [CloneLive] Service is already running. Opening http://127.0.0.1:8787 ...
  start "" "http://127.0.0.1:8787"
  exit /b 0
)

echo [CloneLive] Starting server in a new window...
start "CloneLive Server - close this window to stop" /D "%~dp0" cmd /k npm start

powershell -NoProfile -Command "for ($i=0; $i -lt 40; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8787/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
if errorlevel 1 (
  echo [CloneLive] Server did not become ready. Check the other window for errors.
  pause
  exit /b 1
)

echo [CloneLive] Opening http://127.0.0.1:8787 ...
start "" "http://127.0.0.1:8787"
exit /b 0