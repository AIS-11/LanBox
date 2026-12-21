@echo off
chcp 65001 >nul
title LanBox 蓝匣 - 局域网共享与影音中心
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 20 或更高版本。
  pause
  exit /b 1
)

if not exist "server\node_modules" (
  echo 正在安装服务端依赖...
  call npm --prefix server install
)

if not exist "web\dist\index.html" (
  echo 正在构建前端页面...
  call npm --prefix web install
  call npm --prefix web run build
)

echo.
echo 正在启动 LanBox 服务，按 Ctrl+C 可停止...
node server\src\index.js
pause
