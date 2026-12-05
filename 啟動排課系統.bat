@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在啟動網球教練排課系統...
start "" "http://localhost:3000"
node server.js
pause
