"""
FinFish Backend Server
Orchestrates data ingestion, MiroFish simulation, and Claude synthesis
"""

from flask import Flask, jsonify, request
from flask_cors import CORS
import threading
import json
import os
import time
import sqlite3
from datetime import datetime, timedelta

# Load .env file if present
def _load_env():
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".env")
    if os.path.exists(env_path):
        with open(env_path) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip())
        print("[FinFish] Loaded .env")
_load_env()
from data_pipeline import DataPipeline
from mirofish_client import MiroFishClient
from synthesis_engine import SynthesisEngine
from db import init_db, get_db

app = Flask(__name__)
CORS(app)

# Global state for simulation tracking
simulation_state = {
    "status": "idle",  # idle | fetching | compiling | simulating | synthesizing | complete | error
    "progress": 0,
    "message": "",
    "started_at": None,
    "last_run": None,
    "agent_count": 0,
    "simulation_id": None
}

pipeline = DataPipeline()
mirofish = MiroFishClient()
synthesis = SynthesisEngine()

def run_full_simulation(targets: list, horizons: list, sim_id: str):
    """Full pipeline: data → seed → simulate → synthesize → store"""
    global simulation_state
    db = get_db()

    try:
        # Phase 1: Data Fetching
        simulation_state.update({"status": "fetching", "progress": 5, "message": "Pulling live market, macro & sentiment data..."})
        world_data = pipeline.fetch_all(targets)

        # Phase 2: Seed Compilation
        simulation_state.update({"status": "compiling", "progress": 25, "message": "Compiling World State Brief for MiroFish..."})
        seed_doc = pipeline.compile_seed(world_data, targets, horizons)
        
        # Save seed doc — dynamic path, works on Windows and Linux
        sim_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "simulations")
        os.makedirs(sim_dir, exist_ok=True)
        seed_path = os.path.join(sim_dir, f"{sim_id}_seed.md")
        with open(seed_path, "w", encoding="utf-8") as f:
            f.write(seed_doc)

        # Phase 3: MiroFish Simulation
        simulation_state.update({"status": "simulating", "progress": 40, "message": "Launching MiroFish swarm simulation...", "agent_count": 0})
        sim_result = mirofish.run_simulation(seed_doc, targets, horizons, sim_id, simulation_state)

        # Phase 4: Claude Synthesis
        simulation_state.update({"status": "synthesizing", "progress": 80, "message": "Synthesizing simulation results into recommendations..."})
        recommendations = synthesis.synthesize(sim_result, world_data, targets, horizons)

        # Phase 5: Store Results
        timestamp = datetime.utcnow().isoformat()
        db.execute("""
            INSERT INTO simulations (id, timestamp, seed_doc, sim_result, recommendations, targets, horizons, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            sim_id, timestamp, seed_doc,
            json.dumps(sim_result), json.dumps(recommendations),
            json.dumps(targets), json.dumps(horizons), "complete"
        ))
        db.commit()

        simulation_state.update({
            "status": "complete",
            "progress": 100,
            "message": "Simulation complete. Recommendations ready.",
            "last_run": timestamp,
            "simulation_id": sim_id
        })

    except Exception as e:
        simulation_state.update({
            "status": "error",
            "progress": 0,
            "message": f"Simulation failed: {str(e)}",
        })
        print(f"[FinFish ERROR] {e}")
        import traceback; traceback.print_exc()


@app.route("/api/status", methods=["GET"])
def get_status():
    return jsonify(simulation_state)


@app.route("/api/simulate", methods=["POST"])
def start_simulation():
    global simulation_state
    if simulation_state["status"] in ["fetching", "compiling", "simulating", "synthesizing"]:
        return jsonify({"error": "Simulation already running"}), 409

    data = request.json
    targets = data.get("targets", ["BTC", "ETH", "AAPL", "NVDA", "SPY"])
    horizons = data.get("horizons", ["short", "swing", "long"])
    sim_id = f"sim_{int(time.time())}"

    simulation_state.update({
        "status": "fetching",
        "progress": 1,
        "message": "Initializing...",
        "started_at": datetime.utcnow().isoformat(),
        "simulation_id": sim_id
    })

    thread = threading.Thread(target=run_full_simulation, args=(targets, horizons, sim_id), daemon=True)
    thread.start()

    return jsonify({"simulation_id": sim_id, "message": "Simulation started"})


@app.route("/api/recommendations", methods=["GET"])
def get_recommendations():
    db = get_db()
    limit = request.args.get("limit", 1, type=int)
    rows = db.execute(
        "SELECT * FROM simulations WHERE status='complete' ORDER BY timestamp DESC LIMIT ?", (limit,)
    ).fetchall()
    if not rows:
        return jsonify({"recommendations": [], "message": "No simulations run yet"})
    
    results = []
    for row in rows:
        # The stored recommendations IS the full Claude synthesis object
        # (which already contains a recommendations[] array inside it)
        synthesis = json.loads(row["recommendations"])
        # Merge with metadata — don't double-nest
        entry = {
            "id": row["id"],
            "timestamp": row["timestamp"],
            "targets": json.loads(row["targets"]),
            "horizons": json.loads(row["horizons"]),
        }
        entry.update(synthesis)  # spreads market_regime, recommendations[], top_picks, etc.
        results.append(entry)
    return jsonify(results[0] if limit == 1 else results)


@app.route("/api/history", methods=["GET"])
def get_history():
    db = get_db()
    rows = db.execute(
        "SELECT id, timestamp, targets, horizons, status FROM simulations ORDER BY timestamp DESC LIMIT 20"
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@app.route("/api/market-data", methods=["GET"])
def get_market_data():
    tickers = request.args.get("tickers", "BTC-USD,ETH-USD,AAPL,NVDA,SPY").split(",")
    data = pipeline.fetch_price_snapshot(tickers)
    return jsonify(data)


@app.route("/api/seed/<sim_id>", methods=["GET"])
def get_seed(sim_id):
    sim_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "simulations")
    path = os.path.join(sim_dir, f"{sim_id}_seed.md")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return jsonify({"seed": f.read()})
    return jsonify({"error": "Not found"}), 404


@app.route("/api/roi-data", methods=["GET"])
def get_roi_data():
    """Returns current prices + recommendation confidence for ROI calculator"""
    db = get_db()
    row = db.execute(
        "SELECT recommendations, targets FROM simulations WHERE status='complete' ORDER BY timestamp DESC LIMIT 1"
    ).fetchone()
    
    rec_data = {}
    if row:
        try:
            recs = json.loads(row["recommendations"])
            for r in recs.get("recommendations", []):
                rec_data[r["asset"]] = {
                    "bias": r.get("overall_bias", "neutral"),
                    "confidence": r.get("overall_confidence", 0),
                    "horizons": r.get("horizons", {}),
                    "simulation_insights": r.get("simulation_insights", {}),
                }
        except: pass

    tickers = request.args.get("tickers", "BTC,ETH,SOL,AAPL,NVDA,SPY").split(",")
    prices = pipeline.fetch_price_snapshot(tickers)
    
    return jsonify({"prices": prices, "recommendations": rec_data})


@app.route("/api/mirofish/health", methods=["GET"])
def mirofish_health():
    healthy = mirofish.health_check()
    return jsonify({"connected": healthy, "url": mirofish.base_url})


if __name__ == "__main__":
    init_db()
    print("[FinFish] Server starting on http://localhost:8765")
    app.run(host="0.0.0.0", port=8765, debug=False)
