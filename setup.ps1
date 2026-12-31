param([string]$PythonExe = '')
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not $PythonExe) {
  $bundledPython = Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
  if (Test-Path -LiteralPath $bundledPython) { $PythonExe = $bundledPython }
  elseif (Get-Command py -ErrorAction SilentlyContinue) { $PythonExe = 'py' }
  else { $PythonExe = 'python' }
}
& $PythonExe -c 'import sys; assert sys.version_info >= (3, 12), "Python 3.12+ required"'
if ($LASTEXITCODE -ne 0) { throw 'Please install Python 3.12+, then run setup.ps1 -PythonExe <path>.' }
& $PythonExe -m venv .venv
if ($LASTEXITCODE -ne 0) { throw 'Virtual environment creation failed.' }
$projectPython = Join-Path $PSScriptRoot '.venv/Scripts/python.exe'
if (Get-Command uv -ErrorAction SilentlyContinue) {
  uv pip sync --python $projectPython requirements.txt
} else {
  & $projectPython -m ensurepip --upgrade
  & $projectPython -m pip install -r requirements.txt
}
if ($LASTEXITCODE -ne 0) { throw 'Python dependency installation failed.' }
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Node dependency installation failed. Node 22.12+ is required.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
& $projectPython scripts/generate_samples.py
if ($LASTEXITCODE -ne 0) { throw 'Sample generation failed.' }
& $projectPython scripts/generate_hiring_samples.py
if ($LASTEXITCODE -ne 0) { throw 'Hiring sample generation failed.' }
Write-Host 'Setup complete. Run start.ps1.'
