@echo off
chcp 65001 >nul
echo 正在关闭所有馨福颐养服务...

:: 按端口精确关闭，不误杀其他 Python / Node 进程
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":5000 " ^| findstr "LISTENING"') do (
    echo   关闭 Flask 后端 (PID %%a^)
    taskkill /f /pid %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":5174 " ^| findstr "LISTENING"') do (
    echo   关闭 3D 数字孪生 (PID %%a^)
    taskkill /f /pid %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":5175 " ^| findstr "LISTENING"') do (
    echo   关闭运营后台 (PID %%a^)
    taskkill /f /pid %%a >nul 2>&1
)

:: 关闭三个命令行窗口（按标题匹配）
taskkill /f /fi "WINDOWTITLE eq 3D数字孪生*" >nul 2>&1
taskkill /f /fi "WINDOWTITLE eq 运营后台*" >nul 2>&1
taskkill /f /fi "WINDOWTITLE eq Flask后端*" >nul 2>&1

echo.
echo 已全部关闭。
pause