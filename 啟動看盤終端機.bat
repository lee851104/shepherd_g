@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   SHEPHERD CAPITAL MARKETS - MARKET DASHBOARD
echo   Local Server: http://127.0.0.1:8000
echo ===================================================
start "" "http://127.0.0.1:8000"
node server.js
pause
