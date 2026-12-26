@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js bulunamadi. Node.js 24 veya daha yeni bir surum kurun.
  pause
  exit /b 1
)
node scripts/start-local.mjs
if errorlevel 1 pause
