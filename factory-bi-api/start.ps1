# FactoryBI API Startup Script (PowerShell)
# Usage: .\start.ps1 [--dev] [--port PORT]

param(
    [switch]$dev,
    [int]$port = 5000
)

$ErrorActionPreference = "Stop"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  FactoryBI API - Python 3.12 + FastAPI" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check Python version
$pythonVersion = python --version 2>&1
Write-Host "Python version: $pythonVersion" -ForegroundColor Yellow

# Check if virtual environment exists
if (-not (Test-Path ".venv")) {
    Write-Host "Creating virtual environment..." -ForegroundColor Yellow
    python -m venv .venv
}

# Activate virtual environment
if ($IsWindows -or $env:OS -like "*Windows*") {
    .\.venv\Scripts\Activate.ps1
} else {
    . ./.venv/bin/activate
}

# Install dependencies
Write-Host "Installing dependencies..." -ForegroundColor Yellow
pip install -r requirements.txt --quiet

# Create logs directory
if (-not (Test-Path "logs")) {
    New-Item -ItemType Directory -Path "logs" | Out-Null
}

Write-Host ""
Write-Host "Starting FactoryBI API on port $port..." -ForegroundColor Green
Write-Host "API Documentation: http://localhost:$port/docs" -ForegroundColor Cyan
Write-Host ""

if ($dev) {
    # Development mode with auto-reload
    uvicorn app.main:app --host 0.0.0.0 --port $port --reload
} else {
    # Production mode
    uvicorn app.main:app --host 0.0.0.0 --port $port
}

