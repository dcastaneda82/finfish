import { useState, useEffect, useRef, useCallback } from "react";

const API = "http://localhost:8765/api";

// Modern Wall Street color palette
const C = {
  bg: "#0F1419",        // Deep dark background
  surface: "#1A1F2E",   // Card/panel surface
  surfaceLight: "#242B3D", // Hover state
  border: "#2D3748",    // Border color
  borderAccent: "#3A4557", // Accent border
  accent: "#00D4FF",    // Cyan — primary action
  accentDim: "#0099CC", // Dimmed accent
  success: "#00DD77",   // Clean green for gains
  warning: "#FFAA00",   // Warning orange
  danger: "#FF4444",    // Danger red
  text: "#E8EEF7",      // Primary text
  textDim: "#8A95B0",   // Dim/secondary text
  textMuted: "#5A6B82", // Muted text
  gold: "#FFD700",      // Accent gold
};

// Load fonts + global styles
if (!document.getElementById("finfish-styles-v2")) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=IBM+Plex+Mono:wght@400;600&display=swap";
  document.head.appendChild(link);

  const style = document.createElement("style");
  style.id = "finfish-styles-v2";
  style.textContent = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: ${C.bg};
      color: ${C.text};
      font-family: 'Inter', sans-serif;
      overflow-x: hidden;
      -webkit-font-smoothing: antialiased;
    }
    ::-webkit-scrollbar { width: 6px; }
    ::-webkit-scrollbar-track { background: ${C.surface}; }
    ::-webkit-scrollbar-thumb { background: ${C.borderAccent}; border-radius: 3px; }
    ::-webkit-scrollbar-thumb:hover { background: ${C.accent}; }

    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
    @keyframes slideUp { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
    @keyframes shimmer { 0% { background-position: -1000px 0; } 100% { background-position: 1000px 0; } }

    .spin { animation: spin 1s linear infinite; display: inline-block; }
    .pulse { animation: pulse 2s ease-in-out infinite; }
    .fade-in { animation: fadeIn 0.4s ease; }
    .slide-up { animation: slideUp 0.5s ease forwards; }

    .card {
      background: ${C.surface};
      border: 1px solid ${C.border};
      border-radius: 10px;
      transition: all 0.25s ease;
    }
    .card:hover { border-color: ${C.borderAccent}; background: ${C.surfaceLight}; }

    button {
      font-family: 'Inter', sans-serif;
      cursor: pointer;
      transition: all 0.2s ease;
      border: none;
      border-radius: 6px;
    }
    button:disabled { opacity: 0.5; cursor: not-allowed; }

    input {
      font-family: 'IBM Plex Mono', monospace;
      border: 1px solid ${C.border};
      border-radius: 6px;
      background: ${C.bg};
      color: ${C.text};
      padding: 8px 12px;
      outline: none;
      transition: border 0.2s ease;
    }
    input:focus { border-color: ${C.accent}; box-shadow: 0 0 0 2px ${C.accent}22; }

    .tag {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      font-family: 'IBM Plex Mono', monospace;
    }

    a {
      color: ${C.accent};
      text-decoration: none;
      transition: opacity 0.2s;
    }
    a:hover { opacity: 0.8; }
  `;
  document.head.appendChild(style);
}

// Helpers
const biasColor = (b) => {
  const map = {
    strong_buy: C.success, buy: C.success, bullish: C.success,
    neutral: C.textMuted,
    sell: C.danger, strong_sell: C.danger, bearish: C.danger,
  };
  return map[b] || C.textMuted;
};

const biasLabel = (b) => {
  const map = {
    strong_buy: "STRONG BUY", buy: "BUY", neutral: "NEUTRAL",
    sell: "SELL", strong_sell: "STRONG SELL",
    bullish: "BULLISH", bearish: "BEARISH",
  };
  return map[b] || "—";
};

const confColor = (c) =>
  c >= 70 ? C.success : c >= 50 ? C.gold : c >= 30 ? C.warning : C.danger;

const ProgressBar = ({ value, color, height = 4 }) => (
  <div style={{ height, background: C.bg, borderRadius: 2, overflow: "hidden" }}>
    <div
      style={{
        height: "100%",
        width: `${Math.min(100, value || 0)}%`,
        background: color || C.accent,
        borderRadius: 2,
        transition: "width 0.8s ease",
      }}
    />
  </div>
);

// ════════════════════════════════════════════════════════════════════════════════
// ROOT APP
// ════════════════════════════════════════════════════════════════════════════════

export default function App() {
  const [page, setPage] = useState("dashboard"); // dashboard | results | details | profile
  const [sim, setSim] = useState({
    status: "idle",
    progress: 0,
    message: "",
    agent_count: 0,
    simulation_id: null,
  });
  const [recs, setRecs] = useState(null);
  const [market, setMarket] = useState([]);
  const [history, setHistory] = useState([]);
  const [targets, setTargets] = useState("BTC,ETH,SOL,AAPL,NVDA,SPY");
  const [focusAsset, setFocusAsset] = useState(null);
  const [miroHealth, setMiroHealth] = useState(null);

  const get = async (path) => {
    try {
      const r = await fetch(API + path);
      if (r.ok) return r.json();
    } catch {}
    return null;
  };

  const fetchAll = useCallback(async () => {
    const [status, rec, hist, health] = await Promise.all([
      get("/status"),
      get("/recommendations"),
      get("/history"),
      get("/mirofish/health"),
    ]);
    if (status) setSim(status);
    if (rec?.recommendations) setRecs(rec);
    if (hist) setHistory(Array.isArray(hist) ? hist : []);
    if (health) setMiroHealth(health);
  }, []);

  const fetchMarket = useCallback(async () => {
    const t = targets
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .join(",");
    const data = await get(`/market-data?tickers=${t}`);
    if (Array.isArray(data)) setMarket(data);
  }, [targets]);

  useEffect(() => {
    fetchAll();
    fetchMarket();
    const si = setInterval(fetchAll, 3000);
    const mi = setInterval(fetchMarket, 300000);
    return () => {
      clearInterval(si);
      clearInterval(mi);
    };
  }, [fetchAll, fetchMarket]);

  const isRunning = ["fetching", "compiling", "simulating", "synthesizing"].includes(
    sim.status
  );

  const startSim = async () => {
    const t = targets
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const r = await fetch(`${API}/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targets: t, horizons: ["short", "swing", "long"] }),
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({ error: "Unknown error" }));
        setSim((prev) => ({
          ...prev,
          status: "error",
          message: err.error || `Failed: ${r.status}`,
        }));
      }
    } catch (e) {
      setSim((prev) => ({
        ...prev,
        status: "error",
        message: "Network error — is backend running?",
      }));
    }
  };

  // Main layout
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: "100vh",
        background: C.bg,
      }}
    >
      {/* Header */}
      <Header miroHealth={miroHealth} />

      {/* Market ticker */}
      <MarketTicker market={market} />

      {/* Page content */}
      <div style={{ flex: 1, overflowY: "auto", padding: "24px" }}>
        {page === "dashboard" && (
          <DashboardPage
            sim={sim}
            recs={recs}
            market={market}
            targets={targets}
            setTargets={setTargets}
            onSimulate={startSim}
            isRunning={isRunning}
            onViewResults={() => setPage("results")}
            history={history}
          />
        )}
        {page === "results" && recs && (
          <ResultsPage
            recs={recs}
            onSelectAsset={(asset) => {
              setFocusAsset(asset);
              setPage("details");
            }}
            onBack={() => setPage("dashboard")}
          />
        )}
        {page === "details" && recs && focusAsset && (
          <DetailsPage
            recs={recs}
            focusAsset={focusAsset}
            market={market}
            onBack={() => setPage("results")}
          />
        )}
        {page === "profile" && (
          <ProfilePage onBack={() => setPage("dashboard")} />
        )}
      </div>

      {/* Footer */}
      <Footer onNavigate={setPage} currentPage={page} />
    </div>
  );
}

// ════════════════════════════════════════════════════════════════════════════════
// COMPONENTS
// ════════════════════════════════════════════════════════════════════════════════

function Header({ miroHealth }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "16px 24px",
        borderBottom: `1px solid ${C.border}`,
        background: C.surface,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <div style={{ fontSize: 28 }}>🐠</div>
        <div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 800,
              color: C.accent,
              lineHeight: 1,
            }}
          >
            FINFISH
          </div>
          <div
            style={{
              fontSize: 11,
              color: C.textMuted,
              fontFamily: "'IBM Plex Mono', monospace",
              letterSpacing: "0.1em",
              marginTop: 2,
            }}
          >
            SWARM MARKET INTELLIGENCE
          </div>
        </div>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "6px 12px",
            background: C.bg,
            borderRadius: 6,
            border: `1px solid ${C.border}`,
          }}
        >
          <div
            className={miroHealth?.connected ? "pulse" : ""}
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: miroHealth?.connected ? C.success : C.danger,
            }}
          />
          <span
            style={{
              fontSize: 11,
              fontFamily: "'IBM Plex Mono', monospace",
              color: C.textDim,
            }}
          >
            {miroHealth?.connected ? "LIVE" : "OFFLINE"}
          </span>
        </div>
      </div>
    </div>
  );
}

function MarketTicker({ market }) {
  const scrollRef = useRef(null);

  useEffect(() => {
    const ticker = scrollRef.current;
    if (!ticker || !market.length) return;

    let pos = 0;
    const speed = 0.5;
    const interval = setInterval(() => {
      pos -= speed;
      const scrollWidth = ticker.scrollWidth / 2;
      if (Math.abs(pos) >= scrollWidth) pos = 0;
      ticker.style.transform = `translateX(${pos}px)`;
    }, 16);

    return () => clearInterval(interval);
  }, [market]);

  if (!market.length)
    return (
      <div
        style={{
          height: 32,
          background: C.surface,
          borderBottom: `1px solid ${C.border}`,
        }}
      />
    );

  const items = [...market, ...market];

  return (
    <div
      style={{
        height: 32,
        background: C.surface,
        borderBottom: `1px solid ${C.border}`,
        overflow: "hidden",
      }}
    >
      <div
        ref={scrollRef}
        style={{
          display: "flex",
          width: "max-content",
          whiteSpace: "nowrap",
        }}
      >
        {items.map((d, i) => (
          <span
            key={i}
            style={{
              padding: "0 20px",
              fontSize: 12,
              fontFamily: "'IBM Plex Mono', monospace",
              lineHeight: "32px",
              color:
                d.price == null
                  ? C.textMuted
                  : d.direction === "up"
                  ? C.success
                  : C.danger,
            }}
          >
            {d.symbol} {d.price != null ? `$${Number(d.price).toFixed(2)}` : "—"}
            {d.change_pct != null && (
              <span
                style={{
                  marginLeft: 8,
                  fontSize: 11,
                  opacity: 0.8,
                }}
              >
                {d.direction === "up" ? "▲" : "▼"} {Math.abs(d.change_pct).toFixed(2)}%
              </span>
            )}
            <span style={{ marginLeft: 16, color: C.border }}>|</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function DashboardPage({
  sim,
  recs,
  market,
  targets,
  setTargets,
  onSimulate,
  isRunning,
  onViewResults,
  history,
}) {
  const statusColor = {
    idle: C.textMuted,
    fetching: C.warning,
    compiling: C.warning,
    simulating: C.accent,
    synthesizing: C.accent,
    complete: C.success,
    error: C.danger,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1400 }}>
      {/* Control panel */}
      <div className="card" style={{ padding: 20 }}>
        <div style={{ marginBottom: 12 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: C.textMuted,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              marginBottom: 8,
            }}
          >
            Launch Simulation
          </div>
          <div
            style={{
              display: "flex",
              gap: 12,
              alignItems: "flex-end",
              flexWrap: "wrap",
            }}
          >
            <div style={{ flex: 1, minWidth: 250 }}>
              <input
                value={targets}
                onChange={(e) => setTargets(e.target.value)}
                disabled={isRunning}
                placeholder="BTC,ETH,SOL,AAPL,NVDA,SPY"
                style={{
                  width: "100%",
                  fontSize: 13,
                }}
              />
            </div>
            <button
              onClick={onSimulate}
              disabled={isRunning}
              style={{
                padding: "10px 24px",
                background: isRunning ? C.surface : C.accent,
                color: isRunning ? C.textMuted : C.bg,
                fontWeight: 700,
                fontSize: 12,
                letterSpacing: "0.05em",
              }}
            >
              {isRunning ? (
                <>
                  <span className="spin" style={{ marginRight: 6 }}>
                    ⟳
                  </span>
                  RUNNING
                </>
              ) : (
                "⚡ LAUNCH"
              )}
            </button>
          </div>
        </div>

        {/* Progress */}
        <div style={{ marginTop: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span
              style={{
                fontSize: 11,
                color: statusColor[sim.status] || C.textMuted,
                fontWeight: 600,
                textTransform: "uppercase",
              }}
            >
              {sim.status || "IDLE"}
            </span>
            {sim.agent_count > 0 && (
              <span
                style={{
                  fontSize: 11,
                  color: C.textMuted,
                  fontFamily: "'IBM Plex Mono', monospace",
                }}
              >
                {sim.agent_count} agents
              </span>
            )}
          </div>
          <ProgressBar
            value={sim.progress}
            color={C.accent}
            height={6}
          />
          <div
            style={{
              fontSize: 12,
              color: C.textMuted,
              marginTop: 8,
            }}
          >
            {sim.message || "Ready to simulate"}
          </div>
        </div>
      </div>

      {/* Quick stats + action */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {/* Market snapshot */}
        <div className="card" style={{ padding: 20 }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: C.textMuted,
              marginBottom: 12,
              textTransform: "uppercase",
            }}
          >
            Live Market
          </div>
          {market.length === 0 ? (
            <div style={{ color: C.textMuted, fontSize: 13 }}>Fetching prices...</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {market.map((d) => (
                <div
                  key={d.symbol}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingBottom: 10,
                    borderBottom: `1px solid ${C.border}`,
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{d.symbol}</span>
                  <div style={{ textAlign: "right" }}>
                    <div
                      style={{
                        fontFamily: "'IBM Plex Mono', monospace",
                        fontSize: 13,
                        fontWeight: 500,
                      }}
                    >
                      ${d.price != null ? Number(d.price).toFixed(2) : "—"}
                    </div>
                    {d.change_pct != null && (
                      <div
                        style={{
                          fontSize: 12,
                          color: d.direction === "up" ? C.success : C.danger,
                          fontFamily: "'IBM Plex Mono', monospace",
                        }}
                      >
                        {d.direction === "up" ? "+" : "-"}
                        {Math.abs(d.change_pct).toFixed(2)}%
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* CTA: View results */}
        <div
          className="card"
          style={{
            padding: 20,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            alignItems: "center",
            textAlign: "center",
            background: `linear-gradient(135deg, ${C.accent}15, ${C.gold}10)`,
            border: `1px solid ${C.accent}30`,
          }}
        >
          {recs ? (
            <>
              <div style={{ fontSize: 28, marginBottom: 12 }}>✓</div>
              <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
                Results Ready
              </div>
              <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 16 }}>
                {recs.recommendations?.length || 0} assets analyzed
              </div>
              <button
                onClick={onViewResults}
                style={{
                  padding: "10px 20px",
                  background: C.accent,
                  color: C.bg,
                  fontWeight: 700,
                  fontSize: 13,
                }}
              >
                VIEW RESULTS →
              </button>
            </>
          ) : (
            <>
              <div style={{ fontSize: 28, marginBottom: 12 }}>🐠</div>
              <div style={{ fontSize: 14, color: C.textMuted, lineHeight: 1.6 }}>
                Configure targets and launch a simulation to get AI-powered market insights.
              </div>
            </>
          )}
        </div>
      </div>

      {/* Market regime */}
      {recs?.market_regime && (
        <div className="card slide-up" style={{ padding: 20 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 12,
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: C.textMuted,
                textTransform: "uppercase",
              }}
            >
              Market Regime
            </div>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                color: C.textDim,
                fontFamily: "'IBM Plex Mono', monospace",
              }}
            >
              {recs.market_regime.confidence}% confidence
            </div>
          </div>
          <div
            style={{
              fontSize: 28,
              fontWeight: 800,
              color:
                recs.market_regime.label?.includes("on") || recs.market_regime.label?.includes("bullish")
                  ? C.success
                  : recs.market_regime.label?.includes("off") || recs.market_regime.label?.includes("bearish")
                  ? C.danger
                  : C.warning,
              marginBottom: 12,
            }}
          >
            {(recs.market_regime.label || "").toUpperCase().replace(/-/g, " ")}
          </div>
          <ProgressBar
            value={recs.market_regime.confidence}
            color={C.accent}
            height={6}
          />
          {recs.macro_outlook?.summary && (
            <p style={{ fontSize: 13, color: C.textMuted, marginTop: 12, lineHeight: 1.6 }}>
              {recs.macro_outlook.summary}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ResultsPage({ recs, onSelectAsset, onBack }) {
  const list = recs.recommendations || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 1400 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <div>
          <h2 style={{ fontSize: 24, fontWeight: 800, marginBottom: 4 }}>
            Recommendations
          </h2>
          <p style={{ color: C.textMuted, fontSize: 13 }}>
            {list.length} assets analyzed by swarm intelligence
          </p>
        </div>
        <button
          onClick={onBack}
          style={{
            padding: "8px 16px",
            background: C.surface,
            border: `1px solid ${C.border}`,
            color: C.text,
            fontWeight: 600,
          }}
        >
          ← BACK
        </button>
      </div>

      {/* Grid of asset cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))",
          gap: 16,
        }}
      >
        {list.map((rec) => (
          <div
            key={rec.asset}
            className="card slide-up"
            onClick={() => onSelectAsset(rec.asset)}
            style={{
              padding: 18,
              cursor: "pointer",
              borderColor: biasColor(rec.overall_bias) + "40",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = biasColor(rec.overall_bias);
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = C.border;
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                marginBottom: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 20, fontWeight: 800 }}>{rec.asset}</div>
                <div
                  style={{
                    fontSize: 11,
                    color: C.textMuted,
                    textTransform: "uppercase",
                  }}
                >
                  {rec.asset_type || ""}
                </div>
              </div>
              <span
                className="tag"
                style={{
                  background: biasColor(rec.overall_bias) + "22",
                  color: biasColor(rec.overall_bias),
                }}
              >
                {biasLabel(rec.overall_bias)}
              </span>
            </div>

            <ProgressBar
              value={rec.overall_confidence}
              color={confColor(rec.overall_confidence)}
              height={3}
            />
            <div
              style={{
                fontSize: 11,
                color: confColor(rec.overall_confidence),
                fontFamily: "'IBM Plex Mono', monospace",
                marginTop: 6,
              }}
            >
              {rec.overall_confidence}% confidence
            </div>

            {/* Horizon breakdown */}
            <div style={{ display: "flex", gap: 6, marginTop: 14 }}>
              {["short", "swing", "long"].map((h) => {
                const hz = rec.horizons?.[h];
                if (!hz) return null;
                const hc = biasColor(hz.bias);
                return (
                  <div
                    key={h}
                    style={{
                      flex: 1,
                      background: hc + "11",
                      border: `1px solid ${hc}33`,
                      borderRadius: 6,
                      padding: "6px 4px",
                      textAlign: "center",
                    }}
                  >
                    <div style={{ fontSize: 9, color: C.textMuted }}>
                      {h.slice(0, 3).toUpperCase()}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: hc }}>
                      {hz.confidence}%
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DetailsPage({ recs, focusAsset, market, onBack }) {
  const [horizon, setHorizon] = useState("swing");

  const rec = recs.recommendations?.find((r) => r.asset === focusAsset);
  if (!rec)
    return (
      <div>
        <button onClick={onBack} style={{ marginBottom: 20 }}>
          ← BACK
        </button>
        <div style={{ color: C.textMuted }}>Asset not found.</div>
      </div>
    );

  const hData = rec.horizons?.[horizon];
  const bc = biasColor(rec.overall_bias);
  const mData = market?.find((m) => m.symbol === rec.asset);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 900 }}>
      <button
        onClick={onBack}
        style={{
          alignSelf: "flex-start",
          padding: "8px 16px",
          background: C.surface,
          border: `1px solid ${C.border}`,
          color: C.text,
          fontWeight: 600,
        }}
      >
        ← BACK
      </button>

      {/* Header */}
      <div className="card slide-up" style={{ padding: 24 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            marginBottom: 16,
          }}
        >
          <div>
            <div style={{ fontSize: 32, fontWeight: 800 }}>{rec.asset}</div>
            <div
              style={{
                fontSize: 12,
                color: C.textMuted,
                textTransform: "uppercase",
              }}
            >
              {rec.asset_type}
            </div>
            {mData?.price && (
              <div
                style={{
                  fontSize: 14,
                  fontFamily: "'IBM Plex Mono', monospace",
                  color: C.textDim,
                  marginTop: 4,
                }}
              >
                ${Number(mData.price).toFixed(2)}{" "}
                {mData.change_pct && (
                  <span style={{ color: mData.direction === "up" ? C.success : C.danger }}>
                    {mData.direction === "up" ? "+" : "-"}
                    {Math.abs(mData.change_pct).toFixed(2)}%
                  </span>
                )}
              </div>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: bc }}>
              {biasLabel(rec.overall_bias)}
            </div>
            <div
              style={{
                fontSize: 12,
                color: confColor(rec.overall_confidence),
                fontFamily: "'IBM Plex Mono', monospace",
                marginTop: 4,
              }}
            >
              {rec.overall_confidence}% confidence
            </div>
          </div>
        </div>

        {/* Horizon selector */}
        <div style={{ display: "flex", gap: 8 }}>
          {["short", "swing", "long"].map((h) => {
            const hObj = rec.horizons?.[h];
            const hc = biasColor(hObj?.bias);
            return (
              <button
                key={h}
                onClick={() => setHorizon(h)}
                style={{
                  flex: 1,
                  padding: "10px 8px",
                  background: horizon === h ? hc + "18" : C.bg,
                  border: `1px solid ${horizon === h ? hc : C.border}`,
                  color: horizon === h ? hc : C.textDim,
                  fontWeight: 600,
                  fontSize: 12,
                }}
              >
                <div style={{ textTransform: "uppercase" }}>
                  {h} ({hObj?.label || "N/A"})
                </div>
                <div style={{ fontSize: 10, marginTop: 2 }}>{hObj?.confidence}%</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Horizon detail */}
      {hData && (
        <div className="card slide-up" style={{ padding: 20 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 12,
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: C.textMuted,
                textTransform: "uppercase",
              }}
            >
              {horizon.toUpperCase()} TERM ANALYSIS
            </div>
            <span
              className="tag"
              style={{
                background: biasColor(hData.bias) + "22",
                color: biasColor(hData.bias),
              }}
            >
              {biasLabel(hData.bias)} • {hData.confidence}%
            </span>
          </div>

          {hData.rationale && (
            <p style={{ fontSize: 14, color: C.text, lineHeight: 1.7, marginBottom: 16 }}>
              {hData.rationale}
            </p>
          )}

          {/* Entry/Target/Stop */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
            {[
              ["Entry Zone", hData.entry_zone],
              ["Price Target", hData.target],
              ["Stop Loss", hData.stop_loss],
            ].map(([lbl, val]) =>
              val ? (
                <div key={lbl} style={{ background: C.bg, borderRadius: 8, padding: 12 }}>
                  <div
                    style={{
                      fontSize: 11,
                      color: C.textMuted,
                      fontFamily: "'IBM Plex Mono', monospace",
                      marginBottom: 6,
                      textTransform: "uppercase",
                    }}
                  >
                    {lbl}
                  </div>
                  <div
                    style={{
                      fontFamily: "'IBM Plex Mono', monospace",
                      fontSize: 14,
                      fontWeight: 700,
                      color: C.gold,
                    }}
                  >
                    {val}
                  </div>
                </div>
              ) : null
            )}
          </div>

          {/* Key triggers */}
          {hData.key_triggers?.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: C.textMuted,
                  marginBottom: 8,
                  textTransform: "uppercase",
                }}
              >
                Key Triggers
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {hData.key_triggers.map((t, i) => (
                  <span
                    key={i}
                    className="tag"
                    style={{
                      background: C.accent + "22",
                      color: C.accent,
                    }}
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Invalidation conditions */}
      {rec.invalidation_conditions?.length > 0 && (
        <div className="card slide-up" style={{ padding: 20, background: C.danger + "08" }}>
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: C.danger,
              marginBottom: 12,
              textTransform: "uppercase",
            }}
          >
            ⚠ Invalidation Conditions
          </div>
          <div style={{ fontSize: 13, color: C.textMuted, lineHeight: 1.8 }}>
            {rec.invalidation_conditions.map((c, i) => (
              <div key={i} style={{ marginBottom: 8 }}>
                • {c}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProfilePage({ onBack }) {
  return (
    <div>
      <button onClick={onBack} style={{ marginBottom: 20 }}>
        ← BACK
      </button>
      <div className="card" style={{ padding: 24 }}>
        <h2 style={{ fontSize: 24, fontWeight: 800, marginBottom: 16 }}>
          Account & Platforms
        </h2>
        <p style={{ color: C.textMuted, fontSize: 14, lineHeight: 1.8 }}>
          Use your FinFish insights to place actual trades on your favorite platform.
        </p>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginTop: 20 }}>
          {[
            {
              name: "Robinhood",
              desc: "Commission-free stocks & crypto",
              url: "https://robinhood.com",
            },
            {
              name: "Fidelity",
              desc: "Trusted broker, no minimums",
              url: "https://fidelity.com",
            },
            {
              name: "Coinbase",
              desc: "Buy crypto instantly",
              url: "https://coinbase.com",
            },
            {
              name: "Kraken",
              desc: "Low-fee crypto exchange",
              url: "https://kraken.com",
            },
          ].map((p) => (
            <a
              key={p.name}
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "block",
                background: C.surface,
                border: `1px solid ${C.border}`,
                borderRadius: 8,
                padding: 16,
                textDecoration: "none",
              }}
            >
              <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
                {p.name}
              </div>
              <div style={{ fontSize: 13, color: C.textMuted }}>{p.desc}</div>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

function Footer({ onNavigate, currentPage }) {
  const nav = [
    { id: "dashboard", label: "Dashboard", icon: "📊" },
    { id: "results", label: "Results", icon: "📈" },
    { id: "profile", label: "Platforms", icon: "🔗" },
  ];

  return (
    <div
      style={{
        display: "flex",
        gap: 16,
        padding: "12px 24px",
        borderTop: `1px solid ${C.border}`,
        background: C.surface,
        justifyContent: "center",
      }}
    >
      {nav.map((n) => (
        <button
          key={n.id}
          onClick={() => onNavigate(n.id)}
          style={{
            padding: "8px 16px",
            background: currentPage === n.id ? C.accent + "18" : "transparent",
            border: `1px solid ${currentPage === n.id ? C.accent : "transparent"}`,
            color: currentPage === n.id ? C.accent : C.textDim,
            fontWeight: 600,
            fontSize: 13,
          }}
        >
          {n.icon} {n.label}
        </button>
      ))}
    </div>
  );
}
