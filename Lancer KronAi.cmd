@echo off
REM Lance KronAi (compile puis ouvre l application)
cd /d "%~dp0"
if not exist node_modules (
  echo Premiere utilisation : installation des dependances...
  call npm install || goto :err
)
call npm start || goto :err
exit /b 0
:err
echo.
echo Echec. Lancez : powershell -ExecutionPolicy Bypass -File scripts\diagnostic.ps1
pause
