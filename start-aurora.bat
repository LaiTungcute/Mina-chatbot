@echo off
title MINA AI Launcher
cd /d "%~dp0"
set "PATH=C:\Users\laitu\tools\nodejs;%PATH%"

echo Dang khoi chay MINA AI Backend (cong 3001)...
start "MINA AI Backend" cmd /k "cd /d %~dp0backend && npm.cmd run dev"

echo Dang khoi chay MINA AI Frontend (cong 5173)...
start "MINA AI Frontend" cmd /k "cd /d %~dp0frontend && npm.cmd run dev"

timeout /t 3 /nobreak >nul
start "" http://localhost:5173
echo Ung dung da san sang tai http://localhost:5173
