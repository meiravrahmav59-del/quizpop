@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title QUIZPOP - Public Launcher

echo.
echo  ================================================
echo     QUIZPOP - הפעלה ציבורית למחשב ולטלפון
echo  ================================================
echo.

where node >nul 2>nul
if errorlevel 1 (echo [ERROR] נדרש Node.js 24 ומעלה. התקן מ-https://nodejs.org/& pause& exit /b 1)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 24 (echo [ERROR] נדרש Node.js 24 ומעלה.& node -v& pause& exit /b 1)

set "NEED_SERVER_INSTALL=0"
for %%P in (express socket.io cors bcryptjs uuid) do if not exist "server\node_modules\%%P\package.json" set "NEED_SERVER_INSTALL=1"
if "%NEED_SERVER_INSTALL%"=="1" (
  echo מתקין או מתקן רכיבי שרת...
  call npm --prefix server ci
  if errorlevel 1 (echo [ERROR] התקנת רכיבי השרת נכשלה.& pause& exit /b 1)
)

set "NEED_CLIENT_INSTALL=0"
for %%P in (vite @vitejs\plugin-react react react-dom socket.io-client qrcode three @capacitor\core @capacitor\android @mediapipe\tasks-vision) do if not exist "client\node_modules\%%P\package.json" set "NEED_CLIENT_INSTALL=1"
if not exist "client\node_modules\@rolldown\binding-win32-x64-msvc\package.json" if not exist "client\node_modules\@rolldown\binding-win32-arm64-msvc\package.json" set "NEED_CLIENT_INSTALL=1"
if "%NEED_CLIENT_INSTALL%"=="1" (
  echo מתקין או מתקן רכיבי אתר...
  call npm --prefix client ci --include=optional
  if errorlevel 1 (echo [ERROR] התקנת רכיבי האתר נכשלה.& pause& exit /b 1)
)

echo.
echo בונה מחדש את האתר לפני פתיחת המנהרה...
call npm --prefix client run build
if errorlevel 1 (echo [ERROR] בניית האתר נכשלה. תקן את השגיאות לפני פתיחת המשחק.& pause& exit /b 1)

echo.
echo מאמת שהשרת והמנהרה מפנים לאותו חדר...
node scripts\launch-public.cjs
set "LAUNCH_CODE=%ERRORLEVEL%"
if not "%LAUNCH_CODE%"=="0" pause
exit /b %LAUNCH_CODE%
