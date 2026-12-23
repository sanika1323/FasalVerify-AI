# FasalVerify AI: run as a shared server on this machine's network address.
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\run-server.ps1
# Settings come from the .env file in the project folder (FV_ENV=production, FV_SECRET_KEY, FV_PUBLIC_BASE_URL ...).
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not (Test-Path ".env")) { throw "No .env file. Copy .env.example to .env and set FV_SECRET_KEY first." }

if (-not (Test-Path ".venv")) { python -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install --quiet -r backend\requirements.txt
Push-Location frontend
if (-not (Test-Path "node_modules")) { npm install --no-audit --no-fund }
node build.mjs
Pop-Location

$port = 8000
$ips = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" }).IPAddress
Write-Host ""
Write-Host "FasalVerify AI server is starting (Ctrl+C to stop). Others on the network open:"
foreach ($ip in $ips) { Write-Host "   http://${ip}:$port" }
Write-Host ""
Push-Location backend
# One worker process: processing jobs and agent runs live inside it. No --reload on a shared server.
& ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port $port --workers 1 --proxy-headers --forwarded-allow-ips "127.0.0.1"
Pop-Location
