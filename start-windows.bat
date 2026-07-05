@echo off
setlocal
cd /d "%~dp0"
echo.
echo Starting Maimemo Context...
echo.
echo If this window says Node.js is not recognized, install Node.js first:
echo https://nodejs.org/
echo.
node src/server.js
echo.
pause
