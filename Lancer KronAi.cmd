@echo off
REM Lance KronAi depuis les sources. La fenetre noire se ferme des que l'application s'ouvre.
cd /d "%~dp0"
title Demarrage de KronAi

if not exist node_modules (
  echo Premiere utilisation : installation des dependances, cela peut prendre quelques minutes...
  call npm install || goto :err
)
REM Electron telecharge son moteur dans un script d'installation que les npm recents bloquent.
call node scripts\ensure-electron.mjs || goto :err
echo Compilation...
call npm run build || goto :err

REM Electron est une application graphique : lance sans console, puis cette fenetre se ferme.
echo Ouverture de KronAi...
if not exist "node_modules\electron\dist\electron.exe" (
  echo Le moteur Electron est introuvable.
  goto :err
)
start "" "node_modules\electron\dist\electron.exe" "%~dp0."
exit /b 0

:err
echo.
echo Echec du demarrage. Lancez le diagnostic : powershell -ExecutionPolicy Bypass -File scripts\diagnostic.ps1
pause
exit /b 1
