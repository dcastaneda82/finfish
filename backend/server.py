"""
FinFish Backend Server
Orchestrates data ingestion, MiroFish simulation, and Claude synthesis
"""

from flask import Flask, jsonify, request
from flask_cors import CORS
import threading
import traceback
import json
import os
import time
from datetime import datetime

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

# Global state for simulation tracking — guarded by _state_lock
_state_lock = threading.Lock()
simulation_state = {
    "status": "idle",  # idle | fetching | compiling | simulating | synthesizing | complete | error
    "progress": 0,
    "message": "",
    "started_at": None,
    "last_run": None,
    "agent_count": 0,
    "simulation_id": None
}
SIMULATION_TIMEOUT = 600  # seconds — auto-reset if stuck longer than this


def _start_watchdog():
    """Background thread: auto-reset simulation state if it hangs too long."""
    def watcher():
        while True:
            time.sleep(30)
            with _state_lock:
                status = simulation_state["status"]
                started = simulation_state.get("started_at")
                if status in ("fetching", "compiling", "simulating", "synthesizing"):
                    if started:
                        try:
                            elapsed = (datetime.utcnow() - datetime.fromisoformat(started)).total_seconds()
                            if elapsed > SIMULATION_TIMEOUT:
                                simulation_state.update({
                                    "status": "error",
                                    "progress": 0,
                                    "message": "Simulation timed out — please try again",
                                })
                                print("[FinFish WATCHDOG] Simulation timed out, state reset")
                        except Exception:
                            pass
    threading.Thread(target=watcher, daemon=True, name="watchdog").start()


_start_watchdog()

pipeline = DataPipeline()
mirofish = MiroFishClient()
synthesis_engine = SynthesisEngine()


def _update_state(**kwargs):
    """Thread-safe simulation_state update."""
    with _state_lock:
        simulation_state.update(kwargs)


def _read_state() -> dict:
    """Thread-safe snapshot of simulation_state."""
    with _state_lock:
        return dict(simulation_state)


def run_full_simulation(targets: list, horizons: list, sim_id: str):
    """Full pipeline: data → seed → simulate → synthesize → store"""
    try:
        # Phase 1: Data Fetching
        def _progress(step, msg):
            _update_state(status="fetching", progress=5, message=msg)

        _update_state(status="fetching", progress=5, message="Pulling live market, macro & sentiment data...")
        world_data = pipeline.fetch_all(targets)

        # Phase 2: Seed Compilation
        _update_state(status="compiling", progress=25, message="Compiling World State Brief for MiroFish...")
        seed_doc = pipeline.compile_seed(world_data, targets, horizons)

        # Save seed doc — dynamic path, works on Windows and Linux
        sim_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "simulations")
        os.makedirs(sim_dir, exist_ok=True)
        seed_path = os.path.join(sim_dir, f"{sim_id}_seed.md")
        with open(seed_path, "w", encoding="utf-8") as f:
            f.write(seed_doc)

        # Phase 3: MiroFish Simulation
        # simulation_state passed directly; mirofish makes single-key writes (atomic in CPython)
        # while this thread is the sole writer during the simulation phase.
        _update_state(status="simulating", progress=40, message="Launching MiroFish swarm simulation...", agent_count=0)
        sim_result = mirofish.run_simulation(seed_doc, targets, horizons, sim_id, simulation_state)

        # Phase 4: Claude Synthesis
        _update_state(status="synthesizing", progress=80, message="Synthesizing simulation results into recommendations...")
        recommendations = synthesis_engine.synthesize(sim_result, world_data, targets, horizons)

        # Phase 5: Store Results
        timestamp = datetime.utcnow().isoformat()
        with get_db() as db:
            db.execute("""
                INSERT INTO simulations (id, timestamp, seed_doc, sim_result, recommendations, targets, horizons, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                sim_id, timestamp, seed_doc,
                json.dumps(sim_result), json.dumps(recommendations),
                json.dumps(targets), json.dumps(horizons), "complete"
            ))
            db.commit()

        _update_state(
            status="complete",
            progress=100,
            message="Simulation complete. Recommendations ready.",
            last_run=timestamp,
            simulation_id=sim_id
        )

    except Exception as e:
        _update_state(status="error", progress=0, message=f"Simulation failed: {str(e)}")
        print(f"[FinFish ERROR] {e}")
        traceback.print_exc()


@app.route("/api/status", methods=["GET"])
def get_status():
    return jsonify(_read_state())


@app.route("/api/simulate", methods=["POST"])
def start_simulation():
    with _state_lock:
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


@app.route("/api/reset", methods=["POST"])
def reset_simulation():
    """Force-reset simulation state to idle — useful when a run is stuck."""
    with _state_lock:
        simulation_state.update({
            "status": "idle",
            "progress": 0,
            "message": "Reset by user",
            "started_at": None,
        })
    return jsonify({"status": "idle", "message": "Simulation state reset"})


@app.route("/api/recommendations", methods=["GET"])
def get_recommendations():
    limit = request.args.get("limit", 1, type=int)
    with get_db() as db:
        rows = db.execute(
            "SELECT * FROM simulations WHERE status='complete' ORDER BY timestamp DESC LIMIT ?", (limit,)
        ).fetchall()

    if not rows:
        return jsonify({"recommendations": [], "message": "No simulations run yet"})

    results = []
    for row in rows:
        synthesis_data = json.loads(row["recommendations"])
        entry = {
            "id": row["id"],
            "timestamp": row["timestamp"],
            "targets": json.loads(row["targets"]),
            "horizons": json.loads(row["horizons"]),
        }
        entry.update(synthesis_data)
        results.append(entry)
    return jsonify(results[0] if limit == 1 else results)


@app.route("/api/history", methods=["GET"])
def get_history():
    with get_db() as db:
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
    rec_data = {}
    with get_db() as db:
        row = db.execute(
            "SELECT recommendations, targets FROM simulations WHERE status='complete' ORDER BY timestamp DESC LIMIT 1"
        ).fetchone()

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
        except Exception as e:
            print(f"[ROI] Error parsing recommendations: {e}")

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
