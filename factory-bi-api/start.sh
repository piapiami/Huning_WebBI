#!/bin/bash
# FactoryBI API Startup Script (Bash)
# Usage: ./start.sh [--dev] [--port PORT]

set -e

DEV_MODE=false
PORT=5000

# Parse arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        --dev)
            DEV_MODE=true
            shift
            ;;
        --port)
            PORT="$2"
            shift 2
            ;;
        *)
            shift
            ;;
    esac
done

echo "========================================"
echo "  FactoryBI API - Python 3.12 + FastAPI"
echo "========================================"
echo ""

# Check Python version
echo "Python version: $(python3 --version)"

# Check if virtual environment exists
if [ ! -d ".venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv .venv
fi

# Activate virtual environment
source .venv/bin/activate

# Install dependencies
echo "Installing dependencies..."
pip install -r requirements.txt --quiet

# Create logs directory
mkdir -p logs

echo ""
echo "Starting FactoryBI API on port $PORT..."
echo "API Documentation: http://localhost:$PORT/docs"
echo ""

if [ "$DEV_MODE" = true ]; then
    # Development mode with auto-reload
    uvicorn app.main:app --host 0.0.0.0 --port $PORT --reload
else
    # Production mode
    uvicorn app.main:app --host 0.0.0.0 --port $PORT
fi

