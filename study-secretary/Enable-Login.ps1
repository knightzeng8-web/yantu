$ErrorActionPreference = 'Stop'
$worker = Join-Path $PSScriptRoot 'worker.py'
if (!(Test-Path (Join-Path $PSScriptRoot 'pair.local.json'))) { throw 'Run Start.cmd to pair this computer first.' }
$python = Join-Path $env:ProgramData 'miniconda3\pythonw.exe'
if (!(Test-Path $python)) {
    $python = Join-Path (Split-Path (Get-Command python.exe).Source) 'pythonw.exe'
}
if (!(Test-Path $python)) { throw 'pythonw.exe not found next to python.exe.' }
$startup = [Environment]::GetFolderPath('Startup')
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $startup 'StudySecretary.lnk'))
$link.TargetPath = $python
$link.Arguments = '"' + $worker + '" run'
$link.WorkingDirectory = $PSScriptRoot
$link.Save()
Write-Output 'Enabled at Windows sign-in. Close the foreground worker before the next sign-in.'
