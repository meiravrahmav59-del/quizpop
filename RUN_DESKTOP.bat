@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title PsychoQuiz - Desktop App

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 24 or newer is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 24 (
  echo [ERROR] This project requires Node.js 24 or newer.
  node -v
  pause
  exit /b 1
)

set "NEED_SERVER_INSTALL=0"
for %%P in (express socket.io cors bcryptjs uuid) do if not exist "server\node_modules\%%P\package.json" set "NEED_SERVER_INSTALL=1"
if "%NEED_SERVER_INSTALL%"=="1" (
  echo [1/3] Installing or repairing server dependencies...
  call npm --prefix server ci
  if errorlevel 1 (echo [ERROR] Server dependency installation failed.& pause& exit /b 1)
)
set "NEED_CLIENT_INSTALL=0"
for %%P in (vite @vitejs\plugin-react react react-dom socket.io-client qrcode three @capacitor\core @capacitor\android @mediapipe\tasks-vision) do if not exist "client\node_modules\%%P\package.json" set "NEED_CLIENT_INSTALL=1"
if not exist "client\node_modules\@rolldown\binding-win32-x64-msvc\package.json" if not exist "client\node_modules\@rolldown\binding-win32-arm64-msvc\package.json" set "NEED_CLIENT_INSTALL=1"
if "%NEED_CLIENT_INSTALL%"=="1" (
  echo [2/3] Installing or repairing client dependencies...
  call npm --prefix client ci --include=optional
  if errorlevel 1 (echo [ERROR] Client dependency installation failed.& pause& exit /b 1)
)

echo [3/3] Building the game interface...
call npm --prefix client run build
if errorlevel 1 (
  echo [ERROR] Frontend build failed. Copy the full error message for troubleshooting.
  pause
  exit /b 1
)

node scripts\launch-desktop.cjs --app
if errorlevel 1 pause
