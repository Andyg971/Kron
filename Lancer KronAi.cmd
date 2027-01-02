@echo off
REM Lance Kron depuis les sources. La fenetre noire se ferme des que l'application s'ouvre.
cd /d "%~dp0"
title Demarrage de Kron

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable. Installez-le depuis https://nodejs.org ^(version 22.12 ou plus^).
  goto :err
)
node scripts\check-node.cjs || goto :err

if not exist node_modules (
  echo Premiere utilisation : installation des dependances, cela peut prendre quelques minutes...
  call npm install || goto :err
)
REM Electron telecharge son moteur dans un script d'installation que les npm recents bloquent.
call node scripts\ensure-electron.mjs || goto :err
echo Compilation...
call npm run build || goto :err

REM Electron est une application graphique : lance sans console, puis cette fenetre se ferme.
echo Ouverture de Kron...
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
