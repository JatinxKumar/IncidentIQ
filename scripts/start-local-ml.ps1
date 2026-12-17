$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location "$root/artifacts/artifacts/ml_service"
$previousUrl = $env:DATABASE_URL
try {
    $env:DATABASE_URL = node --env-file=../../api-server/.env -e "process.stdout.write(process.env.DATABASE_URL)"
    if (!$env:DATABASE_URL) { throw 'Local API database configuration unavailable' }
    & ./.venv/Scripts/python.exe -m uvicorn main:app --host 127.0.0.1 --port 8002
} finally {
    $env:DATABASE_URL = $previousUrl
    Pop-Location
}
