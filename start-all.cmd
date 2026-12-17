@echo off
cd /d "%~dp0"

:: Python 路径
set "PATH=C:\Users\Baoz\AppData\Local\Python\bin;%PATH%"

:: 便携 Node
if exist "%~dp0js\.tools\node\node.exe" set "PATH=%~dp0js\.tools\node;%PATH%"

:: 数字孪生 / 运营后台的初始账号密码（已存在账号不会被重置）
if not defined ADMIN_INITIAL_PASSWORD set "ADMIN_INITIAL_PASSWORD=12345"
if not defined TWIN_INITIAL_PASSWORD set "TWIN_INITIAL_PASSWORD=12345"

echo ==========================================
echo   ylsq - Start All Services
echo   Python: C:\Users\Baoz\AppData\Local\Python\bin\python.exe
echo   Node:   %~dp0js\.tools\node\node.exe
echo ==========================================
echo.

echo [0/3] Cleaning old instances on 5000/5174/5175/8888...
powershell -NoProfile -Command "foreach($p in 5000,5174,5175,8888){ try { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { try { Stop-Process -Id $_ -Force -ErrorAction Stop } catch {} } } catch {} }"
ping -n 3 127.0.0.1 >nul

echo [1/3] Starting 3D Digital Twin (5174)...
start "3D-Twin" /d "%~dp0js" "%SystemRoot%\System32\cmd.exe" /k start-dev.cmd
ping -n 4 127.0.0.1 >nul

echo [2/3] Starting Admin Web (5175)...
start "Admin-Web" /d "%~dp0web" "%SystemRoot%\System32\cmd.exe" /k python -u -m http.server 5175
ping -n 2 127.0.0.1 >nul

echo [3/3] Starting Flask Backend (5000) + TCP (8888)...
start "Flask" /d "%~dp0js\backend" "%SystemRoot%\System32\cmd.exe" /k python -u app.py
ping -n 4 127.0.0.1 >nul

echo.
echo    Waiting for services (~10s)...
ping -n 11 127.0.0.1 >nul

echo    Opening browser...
start "" http://localhost:5174/
ping -n 3 127.0.0.1 >nul
start "" http://127.0.0.1:5175/

echo.
echo ==========================================
echo   All services started!
echo.
echo   Flask:    http://127.0.0.1:5000
echo   TCP:      :8888
echo   3D Twin:  http://localhost:5174
echo   Admin:    http://127.0.0.1:5175
echo ==========================================
echo.
echo   Close all windows to stop.
pause