@echo off
title French tutor
if not exist "%~dp0app\node.exe" (
  echo.
  echo   Please unzip the whole folder first: right-click the ZIP file and choose "Extract all".
  echo.
  pause
  exit /b 1
)
"%~dp0app\node.exe" --disable-warning=ExperimentalWarning "%~dp0app\server.mjs"
if errorlevel 1 pause
