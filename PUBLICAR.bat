@echo off
chcp 65001 >nul
title Publicar version nueva - Canta Claro
cd /d "%~dp0"
echo.
echo  Publicar una version nueva del programa para que las otras PC se actualicen solas.
echo.
git rev-parse --git-dir >nul 2>nul
if errorlevel 1 (
  echo  En esta PC la carpeta no esta conectada a GitHub. Publicar desde la PC donde se conecto.
  goto fin
)
set "NOTAS="
set /p NOTAS=" Que cambio en esta version? (Enter para dejar vacio): "
node --no-warnings src\publicar.js "%NOTAS%"
if errorlevel 1 goto error
git add -A
echo.
echo  Archivos que se van a publicar (solo tiene que haber archivos del programa):
git diff --cached --name-only
echo.
git commit -q -m "Version nueva: %NOTAS%"
if errorlevel 1 goto error
git push -q origin main
if errorlevel 1 goto error
echo.
echo  Listo: version publicada. Las otras PC la toman la proxima vez que abran el programa.
goto fin
:error
echo.
echo  ATENCION: algo fallo. La version nueva NO llego a GitHub.
:fin
echo.
pause
