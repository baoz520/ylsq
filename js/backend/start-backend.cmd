@echo off
chcp 65001 >nul
setlocal

echo ========================================
echo 馨福颐养社区 · 数字孪生运营中心 — Python 后端
echo ========================================

:: 检查 Python
where python >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未找到 python，请先安装 Python 并加入 PATH
    pause
    exit /b 1
)

:: 进入后端目录
cd /d "%~dp0"

:: 数字孪生 / 运营后台的初始账号密码（已存在账号不会被重置）
if not defined ADMIN_INITIAL_PASSWORD set "ADMIN_INITIAL_PASSWORD=12345"
if not defined TWIN_INITIAL_PASSWORD set "TWIN_INITIAL_PASSWORD=12345"

:: 安装依赖
echo [1/2] 安装 Python 依赖...
python -m pip install -r requirements.txt
if %errorlevel% neq 0 (
    echo [错误] 依赖安装失败
    pause
    exit /b 1
)

:: 启动后端
echo [2/2] 启动后端 http://127.0.0.1:5000
python app.py

pause
