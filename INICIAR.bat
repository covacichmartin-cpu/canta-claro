@echo off
rem Arranque con ventana de texto (para ver errores). Lo normal es usar el acceso del escritorio.
chcp 65001 >nul
title Canta Claro - modo texto
cd /d "%~dp0"
set "RAIZ=%~dp0.."
set "PUERTO=3019"
set "DATOS=%LOCALAPPDATA%\CantaClaro2019"
if not exist "%RAIZ%\config.ini" goto listo
set "PUERTO=3020"
set "DATOS=%RAIZ%\datos"
for /f "usebackq eol=; tokens=1,* delims==" %%a in ("%RAIZ%\config.ini") do set "%%a=%%b"
:listo
set "PORT=%PUERTO%"
set "DISQUERIA_DATA=%DATOS%"
if defined COPIAS set "DISQUERIA_COPIAS=%COPIAS%"
if defined LISTADOS set "DISQUERIA_LISTADOS=%LISTADOS%"
set "NODE=%RAIZ%\node\node.exe"
if exist "%NODE%" goto abrir
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Instalalo desde https://nodejs.org y volve a abrir este archivo.
  pause
  exit /b 1
)
:abrir
start "" /b cmd /c "timeout /t 3 >nul & start http://localhost:%PUERTO%/"
"%NODE%" --no-warnings src\server.js
pause
