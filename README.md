# 🐠 FinFish — Swarm Intelligence Market Prediction Engine

> For research purposes only. Not financial advice.

FinFish wraps MiroFish's swarm simulation engine with a multi-layer financial data pipeline and a Claude-powered synthesis layer to produce structured, confidence-scored trade recommendations across all time horizons.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        FinFish                              │
│                                                             │
│  ┌─────────────┐    ┌──────────────┐    ┌───────────────┐  │
│  │ Data        │    │  MiroFish    │    │   Claude API  │  │
│  │ Pipeline    │───▶│  Simulation  │───▶│   Synthesis   │  │
│  │             │    │  (localhost  │    │   Engine      │  │
│  │ - yfinance  │    │   :5001)     │    │               │  │
│  │ - RSS news  │    │              │    │ Structured     │  │
│  │ - F&G index │    │ 200 agents   │    │ JSON recs      │  │
│  │ - Macro     │    │ 30 rounds    │    │               │  │
│  └─────────────┘    └──────────────┘    └───────────────┘  │
│         │                                       │           │
│         ▼                                       ▼           │
│  ┌─────────────┐                       ┌───────────────┐   │
│  │  Seed Doc   │                       │   SQLite DB   │   │
│  │  Compiler   │                       │   (history)   │   │
│  └─────────────┘                       └───────────────┘   │
│                                                             │
│  Flask API (port 8765) + React Dashboard (port 3001)        │
└─────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### Prerequisites
- Python 3.11+
- Node.js 18+
- MiroFish running locally on port 5001

### 1. Start MiroFish first
```bash
cd /path/to/MiroFish
npm run dev
```
MiroFish must be running at http://localhost:5001

### 2. Start FinFish
```bash
cd finfish
chmod +x start.sh
./start.sh
```

Open http://localhost:3001

---

## Manual Setup (Step by Step)

### Backend
```bash
cd finfish/backend
pip install -r requirements.txt --break-system-packages
python server.py
# Runs on http://localhost:8765
```

### Frontend
```bash
cd finfish/frontend
npm install
npm run dev
# Runs on http://localhost:3001
```

---

## How It Works

### 1. Data Ingestion (data_pipeline.py)
Fetches a multi-layer world snapshot:
- **Price & Technical**: 90-day OHLCV via yfinance. RSI(14), MA20, MA50, volatility calculated locally.
- **Macro**: VIX, DXY (dollar index), US10Y yield, gold, oil, S&P 500, NASDAQ
- **Sentiment**: Crypto Fear & Greed Index (7-day history)
- **News**: 9 RSS feeds (Reuters, CoinDesk, CoinTelegraph, CNBC, Yahoo Finance, etc.)

### 2. Seed Compilation
All data is compiled into a structured markdown "World State Brief" — a rich document describing the current state of markets, macro, and narratives. This is what MiroFish uses to construct its simulated world.

### 3. MiroFish Simulation (mirofish_client.py)
The seed document is sent to your running MiroFish instance. MiroFish populates a simulated world with:
- Retail traders (FOMO-driven, sentiment-reactive)
- Institutional agents (fundamentals-focused)
- Crypto whales (on-chain signal watchers)
- Algorithmic traders (momentum bots)
- News media agents (narrative-setters)
- Central bank/regulatory agents

Agents interact over N rounds. Emergent behaviors — which assets attract buying, which narratives dominate, sentiment cascades — are tracked.

### 4. Claude Synthesis (synthesis_engine.py)
MiroFish's simulation output + raw market data is sent to Claude (claude-sonnet-4). Claude synthesizes into:
- Market regime classification (risk-on / risk-off / transitional)
- Per-asset recommendations for short/swing/long horizons
- Confidence scores for each
- Entry zones, targets, stop-loss levels
- Simulation insights (whale signals, sentiment cascade risk, dominant agent behaviors)
- Invalidation conditions (what would break the thesis)

### 5. Dashboard (App.jsx)
Four-tab React UI:
- **Dashboard**: Live ticker bar, sim control, regime card, top picks, asset grid
- **Recommendations**: Full detail view with horizon breakdown, entry/target/stop, simulation insights
- **Simulation**: Real-time progress, agent count, history log
- **Seed**: Full World State Brief document for any simulation

---

## Configuration

### Changing MiroFish URL
In `backend/mirofish_client.py`:
```python
mirofish = MiroFishClient(base_url="http://localhost:5001")
```

### Changing Default Targets
In the dashboard UI — just edit the targets field and re-run.

Or in `backend/server.py`:
```python
targets = data.get("targets", ["BTC", "ETH", "AAPL", "NVDA", "SPY"])
```

### Supported Tickers
Crypto: BTC, ETH, SOL, XRP, DOGE, ADA
Stocks: AAPL, NVDA, MSFT, GOOGL, AMZN, TSLA, META, AMD, PLTR, COIN
ETFs: SPY, QQQ
Any valid yfinance ticker will also work.

### Agent Count & Rounds
In `backend/mirofish_client.py`:
```python
def run_simulation(... max_rounds: int = 30, agent_count: int = 200):
```
Increase for more thorough simulations. 200 agents / 30 rounds is a good starting point.
500+ agents will produce richer emergence but cost more API tokens on MiroFish's LLM.

---

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/status | Current simulation state |
| POST | /api/simulate | Start new simulation `{ targets: [], horizons: [] }` |
| GET | /api/recommendations | Latest recommendations |
| GET | /api/history | Simulation history |
| GET | /api/market-data?tickers=BTC,ETH | Live price snapshot |
| GET | /api/mirofish/health | MiroFish connection status |
| GET | /api/seed/:sim_id | Seed document for a simulation |

---

## MiroFish Integration Notes

FinFish attempts to connect to MiroFish via several possible endpoint patterns:
- `/api/simulations`
- `/api/projects`
- `/api/world`

If your MiroFish build uses different endpoints, update `mirofish_client.py` to match.

When MiroFish is not connected, FinFish runs in **demo mode** — market data is still fetched and Claude still synthesizes recommendations based on that data alone, without swarm simulation. Connect MiroFish for full simulation-backed recommendations.

---

## Disclaimer

FinFish is a research tool. All output is for educational and research purposes only. Nothing produced by this system constitutes financial advice. Always do your own due diligence before making any investment decisions.
