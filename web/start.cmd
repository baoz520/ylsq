@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   馨福颐养 · 运营后台
echo   http://127.0.0.1:5175
echo.
echo   需要先启动后端：D:\ylsq\js\backend\app.py（127.0.0.1:5000）
echo   按 Ctrl+C 停止静态服务。
echo.
python -m http.server 5175 --bind 127.0.0.1
pause
