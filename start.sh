#!/usr/bin/env bash
# FinFish — Startup Script
set -e

echo ""
echo "🐠 FinFish — Swarm Intelligence Market Prediction Engine"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Check MiroFish
echo "◎ Checking MiroFish connection..."
if curl -s http://localhost:5001/ > /dev/null 2>&1; then
    echo "✓ MiroFish detected at localhost:5001"
else
    echo "⚠ MiroFish not detected at localhost:5001"
    echo "  → Start MiroFish first: cd /path/to/MiroFish && npm run dev"
    echo "  → FinFish will still run in demo mode without it"
fi

echo ""
echo "◎ Installing Python dependencies..."
pip install -r backend/requirements.txt --break-system-packages -q
echo "✓ Python deps ready"

echo ""
echo "◎ Installing frontend dependencies..."
cd frontend && npm install --silent && cd ..
echo "✓ Frontend deps ready"

echo ""
echo "◎ Starting FinFish services..."
echo ""

# Start backend
cd backend
python server.py &
BACKEND_PID=$!
cd ..

sleep 2

# Start frontend
cd frontend
npm run dev &
FRONTEND_PID=$!
cd ..

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✓ FinFish is running!"
echo ""
echo "  Dashboard   → http://localhost:3001"
echo "  Backend API → http://localhost:8765"
echo "  MiroFish    → http://localhost:5001"
echo ""
echo "Press Ctrl+C to stop all services"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Wait and handle shutdown
trap "echo ''; echo 'Stopping FinFish...'; kill $BACKEND_PID $FRONTEND_PID 2>/dev/null; exit" INT TERM
wait
