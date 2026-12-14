@echo off
setlocal
chcp 65001 >nul
title 学习秘书
cd /d "%~dp0"
if not exist "%~dp0worker.py" (
    echo 找不到同目录的 worker.py。请从已解压的 study-secretary 文件夹启动。
    goto failed
)
if exist "%ProgramData%\miniconda3\python.exe" (
    set "PATH=%ProgramData%\miniconda3;%ProgramData%\miniconda3\Library\bin;%PATH%"
    "%ProgramData%\miniconda3\python.exe" -u "%~dp0worker.py" start
) else (
    where py.exe >nul 2>nul
    if errorlevel 1 (
        python.exe -u "%~dp0worker.py" start
    ) else (
        py.exe -3 -u "%~dp0worker.py" start
    )
)
if not errorlevel 1 exit /b 0
:failed
echo(
echo 学习秘书未启动。请查看上方错误，或截图发来。
echo 可以直接点右上角关闭窗口。
echo 按回车关闭此窗口。
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command "[void][Console]::ReadLine()"
exit /b 1
