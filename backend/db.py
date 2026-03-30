"""Database layer for FinFish"""
import sqlite3
import os

DB_PATH = os.path.join(os.path.dirname(__file__), "../data/finfish.db")

def get_db():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    return db

def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    db = get_db()
    db.execute("""
        CREATE TABLE IF NOT EXISTS simulations (
            id TEXT PRIMARY KEY,
            timestamp TEXT,
            seed_doc TEXT,
            sim_result TEXT,
            recommendations TEXT,
            targets TEXT,
            horizons TEXT,
            status TEXT
        )
    """)
    db.commit()
    print("[DB] Initialized")
