param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$projectPython = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
if (-not (Test-Path -LiteralPath $projectPython) -or -not (Test-Path -LiteralPath 'dist/index.html')) {
  throw 'Run setup.ps1 first.'
}
$listener = Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue
if ($listener) { throw 'Port 8787 is already in use. Open http://127.0.0.1:8787 if the workbench is already running.' }
$process = Start-Process -FilePath $projectPython -ArgumentList @('-m','uvicorn','backend.main:app','--host','127.0.0.1','--port','8787') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
try {
  $ready = $false
  for ($attempt=0; $attempt -lt 30; $attempt++) {
    if ($process.HasExited) { throw 'Service exited before startup. Run the documented foreground command to inspect errors.' }
    try { $null = Invoke-RestMethod 'http://127.0.0.1:8787/api/meta' -TimeoutSec 2; $ready=$true; break } catch { Start-Sleep -Milliseconds 500 }
  }
  if (-not $ready) { throw 'Service startup timed out.' }
  Write-Host 'Workbench: http://127.0.0.1:8787  (Ctrl+C to stop)'
  if (-not $NoBrowser) { Start-Process 'http://127.0.0.1:8787' }
  Wait-Process -Id $process.Id
} finally {
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -ErrorAction SilentlyContinue }
}
