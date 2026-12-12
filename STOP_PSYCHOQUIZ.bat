@echo off
setlocal EnableExtensions
cd /d "%~dp0"
node scripts\stop-server.cjs
pause
