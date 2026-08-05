@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo   FDFN Companion
echo ============================================

where python >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Python не найден. Установите Python 3 с https://www.python.org/downloads/
  echo        При установке отметьте "Add python.exe to PATH".
  pause
  exit /b 1
)

echo [1/2] Проверка / установка yt-dlp...
python -m pip install -r requirements.txt -q
if errorlevel 1 (
  echo [ERROR] Не удалось установить зависимости.
  pause
  exit /b 1
)

echo [2/2] Запуск сервера...
echo.
python server.py
if errorlevel 1 (
  echo.
  echo [ERROR] Companion завершился с ошибкой.
  pause
  exit /b 1
)
