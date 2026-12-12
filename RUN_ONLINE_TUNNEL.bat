@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title PsychoQuiz - Online Tunnel (any network)

where node >nul 2>nul
if errorlevel 1 (echo [ERROR] Node.js is required.& pause& exit /b 1)
where ssh >nul 2>nul
if errorlevel 1 (echo [ERROR] OpenSSH is required. Install it from Windows Optional Features.& pause& exit /b 1)

rem Start the game server if it is not already listening on 3001.
netstat -ano | findstr /r /c:":3001 .*LISTENING" >nul
if errorlevel 1 (
  echo Starting game server...
  start "PsychoQuiz Server" /min cmd /c "node server\index.js"
  timeout /t 3 /nobreak >nul
)

echo.
echo Opening a public tunnel so phones on ANY network can join...
echo The ONLINE ADDRESS will appear below - enter it in the phone app.
echo.
node scripts\online-tunnel.cjs
pause
