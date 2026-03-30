"""
MiroFish Client
Interfaces with a locally running MiroFish instance (default: localhost:5001)
"""

import requests
import time
import json
from typing import Dict, Any


class MiroFishClient:
    
    def __init__(self, base_url=None):
        import os
        base_url = base_url or os.environ.get("MIROFISH_URL", "http://localhost:3000")
        self.base_url = base_url
        self.session = requests.Session()
        self.session.headers.update({"Content-Type": "application/json"})

    def health_check(self) -> bool:
        """Verify MiroFish is running and reachable"""
        try:
            resp = self.session.get(f"{self.base_url}/", timeout=5)
            return resp.status_code < 500
        except Exception:
            return False

    def run_simulation(
        self,
        seed_doc: str,
        targets: list,
        horizons: list,
        sim_id: str,
        state_ref: dict,
        max_rounds: int = 30,
        agent_count: int = 200
    ) -> Dict[str, Any]:
        """
        Full simulation cycle:
        1. Create simulation with seed
        2. Start simulation
        3. Poll for completion
        4. Retrieve results
        """

        # ── Step 1: Create simulation ─────────────────────────────────────────
        print(f"[MiroFish] Creating simulation {sim_id}...")
        create_payload = {
            "title": f"FinFish Market Simulation — {sim_id}",
            "description": f"Financial prediction simulation for: {', '.join(targets)}",
            "seed_content": seed_doc,
            "agent_count": agent_count,
            "rounds": max_rounds,
            "prediction_targets": targets,
            "horizons": horizons,
        }

        # Try the MiroFish API — handle both /api/simulations and /api/projects
        sim_url = None
        for endpoint in ["/api/simulations", "/api/projects", "/api/world"]:
            try:
                resp = self.session.post(
                    f"{self.base_url}{endpoint}",
                    json=create_payload,
                    timeout=30
                )
                if resp.status_code in [200, 201]:
                    data = resp.json()
                    sim_url = endpoint
                    sim_data = data
                    print(f"[MiroFish] Created via {endpoint}: {json.dumps(data)[:200]}")
                    break
            except Exception as e:
                print(f"[MiroFish] {endpoint} failed: {e}")
                continue

        if not sim_url:
            print("[MiroFish] Could not create via API — using mock simulation mode")
            return self._mock_simulation(seed_doc, targets, horizons, state_ref)

        # Extract simulation ID from response
        miro_sim_id = (
            sim_data.get("id") or
            sim_data.get("simulation_id") or
            sim_data.get("project_id") or
            sim_id
        )

        # ── Step 2: Start simulation ──────────────────────────────────────────
        for start_endpoint in [
            f"{sim_url}/{miro_sim_id}/start",
            f"{sim_url}/{miro_sim_id}/run",
            f"{sim_url}/start"
        ]:
            try:
                resp = self.session.post(f"{self.base_url}{start_endpoint}", timeout=15)
                if resp.status_code in [200, 201, 202]:
                    print(f"[MiroFish] Simulation started")
                    break
            except:
                continue

        # ── Step 3: Poll for completion ───────────────────────────────────────
        state_ref["message"] = "MiroFish simulation running — agents active..."
        poll_count = 0
        max_polls = 120  # 10 minutes max
        
        while poll_count < max_polls:
            time.sleep(5)
            poll_count += 1
            
            try:
                status_resp = self.session.get(
                    f"{self.base_url}{sim_url}/{miro_sim_id}",
                    timeout=10
                )
                if status_resp.status_code == 200:
                    status_data = status_resp.json()
                    
                    # Update agent count if available
                    agents = (
                        status_data.get("agent_count") or
                        status_data.get("agents") or
                        status_data.get("num_agents")
                    )
                    if agents:
                        state_ref["agent_count"] = agents

                    # Update progress
                    progress = status_data.get("progress") or status_data.get("completion_pct")
                    if progress:
                        state_ref["progress"] = 40 + int(progress * 0.35)
                    else:
                        state_ref["progress"] = min(75, 40 + poll_count)

                    current_round = status_data.get("current_round") or status_data.get("round", 0)
                    state_ref["message"] = f"Simulating... Round {current_round}/{max_rounds} | {state_ref['agent_count']} agents active"

                    # Check completion
                    sim_status = (
                        status_data.get("status") or
                        status_data.get("state") or ""
                    ).lower()
                    
                    if sim_status in ["complete", "completed", "finished", "done"]:
                        print(f"[MiroFish] Simulation completed after {poll_count} polls")
                        break

            except Exception as e:
                print(f"[MiroFish] Poll error: {e}")

        # ── Step 4: Retrieve results ──────────────────────────────────────────
        print("[MiroFish] Retrieving simulation results...")
        
        results = {}
        for result_endpoint in [
            f"{sim_url}/{miro_sim_id}/report",
            f"{sim_url}/{miro_sim_id}/results",
            f"{sim_url}/{miro_sim_id}",
        ]:
            try:
                resp = self.session.get(f"{self.base_url}{result_endpoint}", timeout=30)
                if resp.status_code == 200:
                    results = resp.json()
                    print(f"[MiroFish] Got results from {result_endpoint}")
                    break
            except Exception as e:
                print(f"[MiroFish] Results fetch failed {result_endpoint}: {e}")

        if not results:
            print("[MiroFish] No results retrieved — using mock synthesis")
            return self._mock_simulation(seed_doc, targets, horizons, state_ref)

        return {
            "source": "mirofish_live",
            "simulation_id": miro_sim_id,
            "raw": results,
            "targets": targets,
            "horizons": horizons,
        }

    def _mock_simulation(self, seed_doc: str, targets: list, horizons: list, state_ref: dict) -> Dict[str, Any]:
        """
        Mock simulation for development/when MiroFish API isn't fully wired.
        Returns structured data that the synthesis engine will use.
        Note: In production, all data comes from real MiroFish simulation.
        """
        print("[MiroFish] Running in mock mode — connect MiroFish for live simulation")
        
        # Simulate agent activity for progress tracking
        for i in range(20):
            time.sleep(0.5)
            state_ref["agent_count"] = min(200, state_ref.get("agent_count", 0) + 10)
            state_ref["progress"] = 40 + i * 1.5
            state_ref["message"] = f"[DEMO MODE] Simulating... {state_ref['agent_count']} agents | Round {i+1}/20"

        return {
            "source": "mock",
            "note": "Connect MiroFish at localhost:5001 for live swarm simulation",
            "targets": targets,
            "horizons": horizons,
            "seed_length": len(seed_doc),
            "agent_behaviors": {
                t: {
                    "retail_sentiment": "mixed",
                    "institutional_flow": "neutral",
                    "narrative_dominance": "macro uncertainty",
                    "emergence": "consolidation before move",
                    "simulated_rounds": 20,
                    "agent_consensus_pct": 52,
                }
                for t in targets
            }
        }
