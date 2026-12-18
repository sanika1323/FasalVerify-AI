# FasalVerify AI: local development on Windows (PowerShell)
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\run-dev.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path ".venv")) {
    Write-Host "Creating Python virtual environment..."
    python -m venv .venv
}
& .\.venv\Scripts\python.exe -m pip install --quiet -r backend\requirements.txt

if ($true) {   # always: picks up newly added packages (fast when nothing changed)
    Write-Host "Installing web client packages..."
    Push-Location frontend; npm install --no-audit --no-fund; Pop-Location
}
Push-Location frontend; node build.mjs; Pop-Location

Write-Host ""
Write-Host "FasalVerify AI is starting at http://localhost:8000  (Ctrl+C to stop)"
Write-Host "Demo sign-in: officer.amravati@fasalverify.demo / FasalVerify@2026"
Push-Location backend
& ..\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
Pop-Location
