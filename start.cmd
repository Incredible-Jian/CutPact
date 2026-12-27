@echo off
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
if exist ".runtime\Scripts\python.exe" (
  ".runtime\Scripts\python.exe" launch.py %*
  goto end
)
py -3.12 -V >nul 2>&1
if not errorlevel 1 (
  py -3.12 launch.py %*
  goto end
)
py -3.13 -V >nul 2>&1
if not errorlevel 1 (
  py -3.13 launch.py %*
  goto end
)
python launch.py %*
:end
if errorlevel 1 (
  echo See the error above. Read README.md for setup help.
  pause
  exit /b 1
)
endlocal
