@echo off
chcp 65001 >nul
setlocal
if exist "%~dp0.tools\node\node.exe" (
  set "PATH=%~dp0.tools\node;%PATH%"
) else (
  set "PATH=D:\BlenderGITHUB\.tools\node;%PATH%"
)
cd /d "%~dp0"
if not exist "node_modules" (
  echo 正在安装依赖...
  call npm install
)
echo.
echo 启动 馨福颐养社区数字孪生，浏览器访问 http://127.0.0.1:5174
echo 关闭此窗口即停止服务。
echo.
call npm run dev
pause
