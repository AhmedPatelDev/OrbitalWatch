$ErrorActionPreference = "Stop"

$RootDir = $PSScriptRoot
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$UvicornExe = Join-Path $BackendDir ".venv\Scripts\uvicorn.exe"
$DistIndex = Join-Path $FrontendDir "dist\index.html"

if (-not (Test-Path $UvicornExe)) {
    Write-Error "Backend virtual environment not found at $UvicornExe"
    exit 1
}

if (-not (Test-Path $DistIndex)) {
    Push-Location $FrontendDir
    try {
        if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
            npm install
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    finally {
        Pop-Location
    }
}

$env:DEMO_MODE = "true"
if (-not $env:HOME_LAT) { $env:HOME_LAT = "53.75" }
if (-not $env:HOME_LON) { $env:HOME_LON = "-2.48" }
if (-not $env:HOME_LABEL) { $env:HOME_LABEL = "Home" }

Write-Host "OrbitalWatch (Demo Mode) -> http://localhost:8080" -ForegroundColor Cyan

Push-Location $BackendDir
try {
    & $UvicornExe app.main:app --host 127.0.0.1 --port 8080
}
finally {
    Pop-Location
}
