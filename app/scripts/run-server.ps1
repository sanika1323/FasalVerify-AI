# FasalVerify AI: run as a shared server on this machine's network address.
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\run-server.ps1
# Settings come from the .env file in the project folder (FV_ENV=production, FV_SECRET_KEY, FV_PUBLIC_BASE_URL ...).
# Another port:  powershell -ExecutionPolicy Bypass -File scripts\run-server.ps1 -Port 8010
param([int]$Port = 8000)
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

# Is the port already taken? If it is an older FasalVerify server, stop it; otherwise move to the next free port.
function Get-PortOwner([int]$p) {
    $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { return Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" }
    return $null
}
$port = $Port
$owner = Get-PortOwner $port
if ($owner) {
    if ($owner.CommandLine -match "app\.main:app") {
        Write-Host "An older FasalVerify AI server (process $($owner.ProcessId)) is using port $port. Stopping it..."
        Stop-Process -Id $owner.ProcessId -Force
        Start-Sleep -Seconds 2
    } else {
        Write-Host "Port $port is used by another program: $($owner.Name) (process $($owner.ProcessId))."
        while (Get-PortOwner $port) { $port++ }
        Write-Host "Using port $port instead. (Add a firewall rule for it if others must connect.)"
    }
}

$ips = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" }).IPAddress
Write-Host ""
Write-Host "FasalVerify AI server is starting (Ctrl+C to stop)."
Write-Host "On this computer open:  http://localhost:$port"
Write-Host "Others on the network open:"
foreach ($ip in $ips) { Write-Host "   http://${ip}:$port" }
Write-Host ""
Push-Location backend
# One worker process: processing jobs and agent runs live inside it. No --reload on a shared server.
& ..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port $port --workers 1 --proxy-headers --forwarded-allow-ips "127.0.0.1"
Pop-Location
