@echo off
chcp 65001 >nul
title DoLaToDo
node "%~dp0setup-release.mjs"
echo.
pause
