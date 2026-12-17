@echo off
setlocal
if "%~1"=="" (set "ADMIN_INITIAL_PASSWORD=12345") else (set "ADMIN_INITIAL_PASSWORD=%~1")
if "%~2"=="" (set "TWIN_INITIAL_PASSWORD=12345") else (set "TWIN_INITIAL_PASSWORD=%~2")
"C:\Users\Baoz\AppData\Local\Python\bin\python.exe" "%~dp0scripts\launch.py"
endlocal
