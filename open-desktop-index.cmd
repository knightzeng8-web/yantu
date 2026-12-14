@echo off
setlocal
set "DESKTOP_INDEX_PYTHON=%ProgramData%\miniconda3\pythonw.exe"
if exist "%DESKTOP_INDEX_PYTHON%" (
    start "" "%DESKTOP_INDEX_PYTHON%" "%~dp0desktop-index-local.pyw"
    exit /b
)
where pythonw.exe >nul 2>nul
if not errorlevel 1 (
    start "" pythonw.exe "%~dp0desktop-index-local.pyw"
    exit /b
)
echo Python was not found. Install Python 3 to launch the local desktop index.
pause
