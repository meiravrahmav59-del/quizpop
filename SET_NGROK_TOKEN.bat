@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
title QUIZPOP - Set ngrok token

set "NGROK_EXE=%~dp0tools\ngrok.exe"
set "NGROK_CONFIG=%~dp0tools\ngrok.yml"

if not exist "%NGROK_EXE%" (
  echo [ERROR] tools\ngrok.exe is missing.
  pause
  exit /b 1
)

echo.
echo  Open the official ngrok token page in your browser:
echo  https://dashboard.ngrok.com/get-started/your-authtoken
echo.
echo  Copy the AUTHTOKEN and paste it below.
echo  The token is saved locally in this project and is never sent to ChatGPT.
echo.
set "TOKEN="
set /p "TOKEN=Paste ngrok authtoken and press Enter: "
if not defined TOKEN (
  echo [ERROR] No token entered. Nothing was changed.
  pause
  exit /b 1
)

"%NGROK_EXE%" config add-authtoken "%TOKEN%" --config "%NGROK_CONFIG%"
set "SAVE_CODE=%ERRORLEVEL%"
set "TOKEN="
if not "%SAVE_CODE%"=="0" (
  echo.
  echo [ERROR] ngrok could not save the token. Check that the token was copied completely.
  pause
  exit /b 1
)

echo.
echo Validating the exact config file used by RUN_PUBLIC_SERVER.bat...
"%NGROK_EXE%" config check --config "%NGROK_CONFIG%"
if errorlevel 1 (
  echo.
  echo [ERROR] ngrok saved the token but config validation failed.
  pause
  exit /b 1
)

findstr /R /C:"^[ ]*authtoken:[ ]*[^ ]" "%NGROK_CONFIG%" >nul
if errorlevel 1 (
  echo.
  echo [ERROR] No authtoken entry was found in tools\ngrok.yml after saving.
  echo Run this file again and carefully paste the token.
  pause
  exit /b 1
)

echo.
echo [OK] ngrok token was saved and the project config passed validation.
echo Now run RUN_PUBLIC_SERVER.bat.
echo Do not share tools\ngrok.yml; it contains your private token.
pause
exit /b 0
