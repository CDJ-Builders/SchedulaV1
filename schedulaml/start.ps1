# start.ps1 - Start SchedulaML Service with guaranteed Python 3.15 runtime
$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
Set-Location $ScriptDir

$VenvPython = Join-Path $ScriptDir ".venv315\Scripts\python.exe"

if (-not (Test-Path $VenvPython)) {
    Write-Host "[SchedulaML] .venv315 not found. Creating a fresh Python 3.15 environment..." -ForegroundColor Yellow
    if (Get-Command uv -ErrorAction SilentlyContinue) {
        & uv venv --python 3.15 (Join-Path $ScriptDir ".venv315")
        & uv pip install -r (Join-Path $ScriptDir "requirements.txt") --python (Join-Path $ScriptDir ".venv315")
    } else {
        Write-Error "[SchedulaML] Could not locate uv. Install uv or create schedulaml/.venv315 with Python 3.15 and schedulaml/requirements.txt."
        exit 1
    }
}

# Verify Python version of .venv
$PyVersion = & $VenvPython -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')"
if ($PyVersion -ne "3.15") {
    Write-Error "[SchedulaML] Incompatible Python $PyVersion in .venv315. SchedulaML requires Python 3.15. Recreate schedulaml/.venv315 with uv venv --python 3.15 .venv315 and reinstall requirements.txt."
    exit 1
}

Write-Host "[SchedulaML] Launching FastAPI inference service on http://127.0.0.1:8001 (Python 3.15)..." -ForegroundColor Green
& $VenvPython -m uvicorn app.main:app --host 127.0.0.1 --port 8001
