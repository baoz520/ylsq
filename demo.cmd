@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

set "PY=C:\Users\Baoz\AppData\Local\Python\bin\python.exe"
set "PATH=%~dp0js\.tools\node;%PATH%"
set "ADMIN_INITIAL_PASSWORD=12345"
set "TWIN_INITIAL_PASSWORD=12345"

set "START_MOCK=0"
set "START_DUAL=0"
if /i "%~1"=="mock" set "START_MOCK=1"
if /i "%~1"=="dual" set "START_DUAL=1"
if /i "%~1"=="all" set "START_MOCK=1" & set "START_DUAL=1"

echo ==========================================
echo   ylsq - One-click DEMO
echo   usage: demo.cmd [mock^|dual^|all]
echo ==========================================

call :check_port 5174
if "%PORT_ONLINE%"=="1" (
  echo [SKIP] 3D Twin 5174 already running
) else (
  echo [START] 3D Twin 5174
  start "3D-Twin" /d "%~dp0js" "%SystemRoot%\System32\cmd.exe" /k start-dev.cmd
)

call :check_port 5175
if "%PORT_ONLINE%"=="1" (
  echo [SKIP] Admin Web 5175 already running
) else (
  echo [START] Admin Web 5175
  start "Admin-Web" /d "%~dp0web" "%SystemRoot%\System32\cmd.exe" /k %PY% -u -m http.server 5175
)

call :check_port 5000
if "%PORT_ONLINE%"=="1" (
  echo [SKIP] Flask 5000 already running
) else (
  echo [START] Flask 5000 + TCP 8888
  start "Flask" /d "%~dp0js\backend" "%SystemRoot%\System32\cmd.exe" /k %PY% -u app.py
)

ping -n 15 127.0.0.1 >nul

call :check_port 8888
if "%PORT_ONLINE%"=="0" echo [WARN] TCP 8888 not listening - check Flask if you need device ingest

echo.
echo Opening demo pages...
start "" http://127.0.0.1:5174/live-demo.html
start "" http://127.0.0.1:5174/
start "" http://127.0.0.1:5175/

if "%START_MOCK%"=="1" (
  echo [START] Mock data sender
  start "Mock-Data" /d "%~dp0js\backend" "%SystemRoot%\System32\cmd.exe" /k %PY% ../scripts/send-mock-data.py --alerts --calls --interval 3
)

if "%START_DUAL%"=="1" (
  call :check_port 5100
  if "%PORT_ONLINE%"=="1" (
    echo [SKIP] Dual gateway 5100 already running
  ) else (
    echo [START] Dual system 5100/5101/5102
    start "Dual" /d "%~dp0dual" "%SystemRoot%\System32\cmd.exe" /k start-dual.cmd
    ping -n 10 127.0.0.1 >nul
  )
  start "" http://127.0.0.1:5100/admin/
  start "" http://127.0.0.1:5100/twin/
)

echo.
echo Demo ready:
echo   Modeling : http://127.0.0.1:5174/live-demo.html
echo   Twin     : http://127.0.0.1:5174/
echo   Admin    : http://127.0.0.1:5175/
echo.
pause
exit /b

:check_port
set "PORT_ONLINE=0"
netstat -ano | findstr /R /C:":%1 " | findstr /C:"LISTENING" >nul 2>&1
if not errorlevel 1 set "PORT_ONLINE=1"
exit /b
