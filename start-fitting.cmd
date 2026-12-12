@echo off
setlocal
where.exe py >nul 2>&1
if errorlevel 1 goto use_python
py -3 "%~dp0wearcast_fitting.py" --open
goto finished
:use_python
python "%~dp0wearcast_fitting.py" --open
:finished
if errorlevel 1 pause
