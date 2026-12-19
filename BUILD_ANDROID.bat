@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title PsychoQuiz - Build Android APK

echo ================================================
echo   PsychoQuiz - Android APK Builder
echo ================================================
echo.

where node >nul 2>nul
if errorlevel 1 (echo [ERROR] Node.js 24 or newer is required. Install Node.js from https://nodejs.org/ & pause & exit /b 1)
where npm >nul 2>nul
if errorlevel 1 (echo [ERROR] npm was not found. Reinstall Node.js with npm included.& pause& exit /b 1)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 24 (echo [ERROR] Node.js 24 or newer is required.& node -v& pause& exit /b 1)
if not exist "client\android\gradlew.bat" (echo [ERROR] Android Gradle wrapper is missing.& pause& exit /b 1)

rem Detect the standard Android Studio SDK location when environment variables are not set.
if not defined ANDROID_HOME if defined ANDROID_SDK_ROOT set "ANDROID_HOME=%ANDROID_SDK_ROOT%"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
if not defined ANDROID_HOME if exist "%USERPROFILE%\AppData\Local\Android\Sdk\platform-tools\adb.exe" set "ANDROID_HOME=%USERPROFILE%\AppData\Local\Android\Sdk"
if not defined ANDROID_HOME if exist "C:\Android\Sdk\platform-tools\adb.exe" set "ANDROID_HOME=C:\Android\Sdk"
if not defined ANDROID_HOME if defined ANDROID_SDK_ROOT set "ANDROID_HOME=%ANDROID_SDK_ROOT%"

if not defined ANDROID_HOME (
  echo [ERROR] Android SDK was not found on this computer.
  echo.
  echo Install Android Studio, then open More Actions ^> SDK Manager.
  echo Install Android SDK Platform for Android 17 / API 37 (Cinnamon Bun),
  echo Android SDK Build-Tools 37.x, Platform-Tools, and Command-line Tools.
  echo The usual SDK path is:
  echo %LOCALAPPDATA%\Android\Sdk
  echo.
  echo Opening the Android Studio download page...
  start "" "https://developer.android.com/studio"
  pause
  exit /b 1
)

rem Android 17 / API 37 is published as a versioned platform folder
rem (for example platforms\android-37.0), not necessarily android-37.
set "ANDROID_PLATFORM_DIR="
for /d %%D in ("%ANDROID_HOME%\platforms\android-37*") do (
  if exist "%%~fD\android.jar" set "ANDROID_PLATFORM_DIR=%%~fD"
)
if not defined ANDROID_PLATFORM_DIR (
  echo [ERROR] Android SDK was found, but the Android API 37 platform package was not found.
  echo Checked: %ANDROID_HOME%\platforms\android-37*\android.jar
  echo.
  echo Android 17 API 37 is commonly installed as android-37.0.
  echo Open Android Studio ^> More Actions ^> SDK Manager ^> SDK Platforms.
  echo Expand Android Cinnamon Bun and install Android SDK Platform.
  echo Then run this file again.
  pause
  exit /b 1
)

rem API 37 uses the matching 37.x Build-Tools package.
rem If 37.x is not installed, fall back to the newest available Build-Tools:
rem Gradle/AGP picks the actual toolchain, so an older build-tools usually still works.
set "ANDROID_BUILD_TOOLS_DIR="
for /d %%D in ("%ANDROID_HOME%\build-tools\37.*") do (
  if exist "%%~fD\aapt.exe" set "ANDROID_BUILD_TOOLS_DIR=%%~fD"
)
if not defined ANDROID_BUILD_TOOLS_DIR (
  for /f "delims=" %%D in ('dir /b /ad /o-n "%ANDROID_HOME%\build-tools" 2^>nul') do (
    if not defined ANDROID_BUILD_TOOLS_DIR if exist "%ANDROID_HOME%\build-tools\%%D\aapt.exe" set "ANDROID_BUILD_TOOLS_DIR=%ANDROID_HOME%\build-tools\%%D"
  )
)
if not defined ANDROID_BUILD_TOOLS_DIR (
  echo [ERROR] Android SDK Platform API 37 was found, but no usable Build-Tools are installed.
  echo Platform: %ANDROID_PLATFORM_DIR%
  echo Open Android Studio ^> More Actions ^> SDK Manager ^> SDK Tools.
  echo Expand Android SDK Build-Tools and install the latest version.
  pause
  exit /b 1
)
if not exist "%ANDROID_HOME%\platform-tools\adb.exe" (
  echo [ERROR] Android SDK Platform-Tools are missing.
  echo Open Android Studio ^> More Actions ^> SDK Manager ^> SDK Tools.
  echo Install Android SDK Platform-Tools.
  pause
  exit /b 1
)

rem Prefer Android Studio's bundled JDK when JAVA_HOME is not configured.
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
if not defined JAVA_HOME if exist "%LOCALAPPDATA%\Programs\Android Studio\jbr\bin\java.exe" set "JAVA_HOME=%LOCALAPPDATA%\Programs\Android Studio\jbr"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
node scripts\check-java.cjs
if errorlevel 1 (
  if exist "%ProgramFiles%\Android\Android Studio\jbr\bin\java.exe" (
    set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
    set "PATH=%ProgramFiles%\Android\Android Studio\jbr\bin;%PATH%"
  ) else if exist "%LOCALAPPDATA%\Programs\Android Studio\jbr\bin\java.exe" (
    set "JAVA_HOME=%LOCALAPPDATA%\Programs\Android Studio\jbr"
    set "PATH=%LOCALAPPDATA%\Programs\Android Studio\jbr\bin;%PATH%"
  )
  node scripts\check-java.cjs
  if errorlevel 1 (
    echo [ERROR] Java 21 or newer is required. Install Android Studio with its bundled JBR or configure JAVA_HOME to JDK 21+.
    pause
    exit /b 1
  )
)

rem Generate machine-specific local.properties automatically; do not ship this file in the ZIP.
set "ANDROID_HOME_FORWARD=%ANDROID_HOME:\=/%"
> "client\android\local.properties" echo sdk.dir=%ANDROID_HOME_FORWARD%
set "ANDROID_SDK_ROOT=%ANDROID_HOME%"

echo Android SDK: %ANDROID_HOME%
echo Android Platform: %ANDROID_PLATFORM_DIR%
echo Android Build-Tools: %ANDROID_BUILD_TOOLS_DIR%
echo Java:
java -version
echo.

echo [1/5] Installing client dependencies...
cd client
call npm ci --include=optional
if errorlevel 1 (echo [ERROR] Client dependency installation failed.& cd ..& pause& exit /b 1)

echo [2/5] Building web application...
call npm run build
if errorlevel 1 (echo [ERROR] Web build failed. See errors above.& cd ..& pause& exit /b 1)

echo [3/5] Syncing Capacitor Android project...
call npx cap sync android
if errorlevel 1 (echo [ERROR] Capacitor sync failed.& cd ..& pause& exit /b 1)
cd ..

echo [4/5] Building debug APK...
call client\android\gradlew.bat -p client\android assembleDebug
if errorlevel 1 (
  echo [ERROR] Gradle build failed.
  echo Check that Android API 37, Build-Tools 37.x and a compatible JDK are installed.
  echo If Gradle reports a missing android-37 folder although android-37.0 exists,
  echo send the complete Gradle error so the SDK platform resolver can be patched.
  pause
  exit /b 1
)

if not exist "client\android\app\build\outputs\apk\debug\app-debug.apk" (echo [ERROR] APK output not found.& pause& exit /b 1)
if not exist "release" mkdir release
copy /Y "client\android\app\build\outputs\apk\debug\app-debug.apk" "release\PsychoQuiz-debug.apk" >nul
if errorlevel 1 (echo [ERROR] Could not copy the APK to the release folder.& pause& exit /b 1)

echo.
echo [5/5] SUCCESS! APK created:
echo %~dp0release\PsychoQuiz-debug.apk
echo This is a DEBUG APK for testing, not a Play Store release.
start "" "%~dp0release"
pause
