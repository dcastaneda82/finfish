import { useState, useEffect, useRef, useCallback } from "react";

const hostname = window.location.hostname;
const API = `http://${hostname}:8765/api`;

const C = {
  bg: "#070B14", surface: "#0D1525", border: "#1A2540",
  borderBright: "#2A3F6F", accent: "#00E5FF", accentDim: "#00A8BD",
  gold: "#FFB800", green: "#00FF88", red: "#FF3860",
  orange: "#FF8C00", text: "#E2EAF8", muted: "#5A7099", panel: "#0A1220",
};

// inject fonts + global styles once
if (!document.getElementById("finfish-styles")) {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Syne:wght@400;600;700;800&display=swap";
  document.head.appendChild(link);

  const style = document.createElement("style");
  style.id = "finfish-styles";
  style.textContent = `
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: ${C.bg}; color: ${C.text}; font-family: 'Syne', sans-serif; overflow-x: hidden; }
    ::-webkit-scrollbar { width: 4px; }
    ::-webkit-scrollbar-track { background: ${C.surface}; }
    ::-webkit-scrollbar-thumb { background: ${C.borderBright}; border-radius: 2px; }
    @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes fadeUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
    .spin { animation: spin 1s linear infinite; display: inline-block; }
    .blink { animation: blink 1.5s ease-in-out infinite; }
    .fade-up { animation: fadeUp 0.35s ease forwards; }
    .panel {
      background: ${C.surface};
      border: 1px solid ${C.border};
      border-radius: 8px;
      position: relative;
    }
    .mono { font-family: 'Space Mono', monospace; }
    .tag {
      display: inline-block; padding: 2px 8px; border-radius: 3px;
      font-size: 10px; font-weight: 700; letter-spacing: 0.07em;
      text-transform: uppercase; font-family: 'Space Mono', monospace;
    }
    button { font-family: 'Syne', sans-serif; }
  `;
  document.head.appendChild(style);
}

// helpers
const biasColor = b => ({ strong_buy: C.green, buy: "#00CC66", neutral: C.muted, sell: "#FF6680", strong_sell: C.red, bullish: C.green, bearish: C.red }[b] || C.muted);
const biasLabel = b => ({ strong_buy: "STRONG BUY", buy: "BUY", neutral: "NEUTRAL", sell: "SELL", strong_sell: "STRONG SELL", bullish: "BULLISH", bearish: "BEARISH" }[b] || (b || "—").toUpperCase());
const confColor = c => c >= 70 ? C.green : c >= 50 ? C.gold : c >= 30 ? C.orange : C.red;

const Bar = ({ pct, color, height = 4 }) => (
  <div style={{ height, background: C.border, borderRadius: 2, overflow: "hidden" }}>
    <div style={{ height: "100%", width: `${Math.min(100, pct || 0)}%`, background: color || C.accent, borderRadius: 2, transition: "width 0.8s ease" }} />
  </div>
);

const Label = ({ text }) => (
  <div style={{ fontSize: 9, color: C.muted, fontFamily: "'Space Mono',monospace", letterSpacing: "0.12em", textTransform: "uppercase", marginBottom: 6 }}>{text}</div>
);

// ── Root ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [sim, setSim] = useState({ status: "idle", progress: 0, message: "", agent_count: 0, simulation_id: null });
  const [recs, setRecs] = useState(null);
  const [market, setMarket] = useState([]);
  const [history, setHistory] = useState([]);
  const [miroHealth, setMiroHealth] = useState(null);
  const [targets, setTargets] = useState("BTC,ETH,SOL,AAPL,NVDA,SPY");
  const [focusAsset, setFocusAsset] = useState(null);
  const [seedDoc, setSeedDoc] = useState("");
  const pollRef = useRef(null);

  const get = async (path) => { try { const r = await fetch(API + path); if (r.ok) return r.json(); } catch {} return null; };

  const fetchAll = useCallback(async () => {
    const [status, rec, hist, health] = await Promise.all([
      get("/status"), get("/recommendations"), get("/history"), get("/mirofish/health")
    ]);
    if (status) setSim(status);
    if (rec && rec.recommendations) setRecs(rec);
    if (hist) setHistory(Array.isArray(hist) ? hist : []);
    if (health) setMiroHealth(health);
  }, []);

  const fetchMarket = useCallback(async () => {
    const t = targets.split(",").map(s => s.trim()).filter(Boolean).join(",");
    const data = await get(`/market-data?tickers=${t}`);
    if (Array.isArray(data)) setMarket(data);
  }, [targets]);

  useEffect(() => {
    fetchAll();
    fetchMarket();
    const si = setInterval(fetchAll, 3000);
    const mi = setInterval(fetchMarket, 300000);
    return () => { clearInterval(si); clearInterval(mi); };
  }, [fetchAll, fetchMarket]);

  const isRunning = ["fetching","compiling","simulating","synthesizing"].includes(sim.status);

  const startSim = async () => {
    const t = targets.split(",").map(s => s.trim()).filter(Boolean);
    await fetch(`${API}/simulate`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targets: t, horizons: ["short","swing","long"] })
    }).catch(() => {});
  };

  const loadSeed = async (id) => {
    const d = await get(`/seed/${id}`);
    if (d?.seed) { setSeedDoc(d.seed); setTab("seed"); }
  };

  const navItems = ["dashboard","recommendations","roi simulator","simulation","seed"];

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"12px 24px", borderBottom:`1px solid ${C.border}`, background: C.surface }}>
        <div style={{ display:"flex", alignItems:"center", gap:12 }}>
          <span style={{ fontSize:28 }}>🐠</span>
          <div>
            <div style={{ fontFamily:"'Syne',sans-serif", fontWeight:800, fontSize:20, background:`linear-gradient(135deg,${C.accent},${C.gold})`, WebkitBackgroundClip:"text", WebkitTextFillColor:"transparent" }}>FINFISH</div>
            <div style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace", letterSpacing:"0.15em" }}>SWARM INTELLIGENCE · MARKET PREDICTION</div>
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:16 }}>
          <div style={{ display:"flex", alignItems:"center", gap:6 }}>
            <div className={miroHealth?.connected ? "blink" : ""} style={{ width:8, height:8, borderRadius:"50%", background: miroHealth?.connected ? C.green : C.red }} />
            <span style={{ fontSize:10, fontFamily:"'Space Mono',monospace", color:C.muted }}>MIROFISH {miroHealth?.connected ? "LIVE" : "OFFLINE"}</span>
          </div>
        </div>
      </div>

      {/* Ticker */}
      <TickerBar data={market} />

      {/* Nav */}
      <div style={{ display:"flex", gap:2, padding:"10px 20px 0", borderBottom:`1px solid ${C.border}`, background:C.panel }}>
        {navItems.map(t => (
          <button key={t} onClick={() => setTab(t)} style={{
            padding:"7px 16px", background: tab===t ? C.accent+"18" : "transparent",
            border:"none", borderBottom: tab===t ? `2px solid ${C.accent}` : "2px solid transparent",
            color: tab===t ? C.accent : C.muted, cursor:"pointer", fontWeight:700, fontSize:11,
            letterSpacing:"0.1em", textTransform:"uppercase", transition:"all 0.15s"
          }}>{t}</button>
        ))}
      </div>

      {/* Body */}
      <div style={{ flex:1, padding:20, overflowY:"auto" }}>
        {tab === "dashboard" && <Dashboard sim={sim} recs={recs} market={market} targets={targets} setTargets={setTargets} onSim={startSim} isRunning={isRunning} onFocus={a => { setFocusAsset(a); setTab("recommendations"); }} />}
        {tab === "recommendations" && <Recommendations recs={recs} focusAsset={focusAsset} setFocusAsset={setFocusAsset} />}
        {tab === "roi simulator" && <ROISimulator recs={recs} market={market} />}
        {tab === "simulation" && <Simulation sim={sim} history={history} onLoadSeed={loadSeed} />}
        {tab === "seed" && <Seed doc={seedDoc} simId={sim.simulation_id} />}
      </div>

      {/* Footer */}
      <div style={{ padding:"7px 24px", borderTop:`1px solid ${C.border}`, background:C.surface, textAlign:"center" }}>
        <span style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace", letterSpacing:"0.1em" }}>
          ⚠ FOR RESEARCH PURPOSES ONLY · NOT FINANCIAL ADVICE
        </span>
      </div>
    </div>
  );
}

// ── Ticker Bar ────────────────────────────────────────────────────────────────
function TickerBar({ data }) {
  const [offset, setOffset] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    if (!data?.length) return;
    let x = 0;
    const id = setInterval(() => {
      x -= 0.5;
      const el = ref.current;
      if (el) {
        const half = el.scrollWidth / 2;
        if (Math.abs(x) >= half) x = 0;
        el.style.transform = `translateX(${x}px)`;
      }
    }, 16);
    return () => clearInterval(id);
  }, [data]);

  if (!data?.length) return <div style={{ height:26, background:C.panel, borderBottom:`1px solid ${C.border}` }} />;

  const items = [...data, ...data];
  return (
    <div style={{ height:26, background:C.panel, borderBottom:`1px solid ${C.border}`, overflow:"hidden" }}>
      <div ref={ref} style={{ display:"flex", width:"max-content" }}>
        {items.map((d, i) => (
          <span key={i} style={{ padding:"0 18px", fontSize:11, fontFamily:"'Space Mono',monospace", lineHeight:"26px", whiteSpace:"nowrap",
            color: d.price == null ? C.muted : d.direction === "up" ? C.green : C.red }}>
            {d.symbol} {d.price != null ? `$${Number(d.price).toLocaleString()}` : "—"}
            {d.change_pct != null ? ` ${d.direction==="up"?"▲":"▼"}${Math.abs(d.change_pct).toFixed(2)}%` : ""}
            <span style={{ color:C.border, marginLeft:16 }}>|</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// ── Dashboard ─────────────────────────────────────────────────────────────────
function Dashboard({ sim, recs, market, targets, setTargets, onSim, isRunning, onFocus }) {
  const statusColor = { idle:C.muted, fetching:C.gold, compiling:C.orange, simulating:C.accent, synthesizing:C.accentDim, complete:C.green, error:C.red };
  const sc = statusColor[sim.status] || C.muted;

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      {/* Control Panel */}
      <div className="panel" style={{ padding:"16px 20px" }}>
        <div style={{ display:"flex", gap:12, alignItems:"flex-end", flexWrap:"wrap" }}>
          <div style={{ flex:1, minWidth:200 }}>
            <Label text="Target Assets (comma-separated)" />
            <input value={targets} onChange={e => setTargets(e.target.value)} disabled={isRunning}
              style={{ width:"100%", background:C.bg, border:`1px solid ${C.borderBright}`, borderRadius:4,
                padding:"8px 12px", color:C.text, fontFamily:"'Space Mono',monospace", fontSize:12, outline:"none" }} />
          </div>
          <button onClick={onSim} disabled={isRunning} style={{
            padding:"9px 24px", background: isRunning ? C.surface : C.accent,
            border:`1px solid ${isRunning ? C.border : C.accent}`, borderRadius:4,
            color: isRunning ? C.muted : C.bg, fontWeight:800, fontSize:12,
            letterSpacing:"0.08em", cursor: isRunning ? "not-allowed" : "pointer", transition:"all 0.2s"
          }}>
            {isRunning ? <><span className="spin">⟳</span> RUNNING...</> : "⚡ LAUNCH SIMULATION"}
          </button>
          <div style={{ flex:2, minWidth:220 }}>
            <div style={{ display:"flex", justifyContent:"space-between", marginBottom:5 }}>
              <span style={{ fontSize:10, color:sc, fontFamily:"'Space Mono',monospace", textTransform:"uppercase", letterSpacing:"0.1em" }}>{sim.status}</span>
              {sim.agent_count > 0 && <span style={{ fontSize:10, color:C.muted, fontFamily:"'Space Mono',monospace" }}>{sim.agent_count} agents</span>}
            </div>
            <Bar pct={sim.progress} color={`linear-gradient(90deg,${C.accent},${C.gold})`} height={6} />
            <div style={{ fontSize:10, color:C.muted, fontFamily:"'Space Mono',monospace", marginTop:4 }}>{sim.message || "Ready"}</div>
          </div>
        </div>
      </div>

      {/* Grid */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(280px,1fr))", gap:14 }}>
        {/* Market snapshot */}
        <div className="panel" style={{ padding:"16px 18px" }}>
          <Label text="Live Market" />
          {market.length === 0 ? <div style={{ color:C.muted, fontSize:12 }}>Fetching...</div> :
            market.map(d => (
              <div key={d.symbol} style={{ display:"flex", justifyContent:"space-between", padding:"5px 0", borderBottom:`1px solid ${C.border}22` }}>
                <span style={{ fontFamily:"'Space Mono',monospace", fontWeight:700, fontSize:12 }}>{d.symbol}</span>
                <div style={{ textAlign:"right" }}>
                  <div style={{ fontFamily:"'Space Mono',monospace", fontSize:12 }}>{d.price != null ? `$${Number(d.price).toLocaleString()}` : "—"}</div>
                  {d.change_pct != null && <div style={{ fontSize:10, color: d.direction==="up" ? C.green : C.red, fontFamily:"'Space Mono',monospace" }}>
                    {d.direction==="up"?"▲":"▼"} {Math.abs(d.change_pct).toFixed(2)}%
                  </div>}
                </div>
              </div>
            ))}
        </div>

        {/* Regime */}
        {recs?.market_regime && (
          <div className="panel fade-up" style={{ padding:"16px 18px" }}>
            <Label text="Market Regime" />
            <div style={{ fontSize:22, fontWeight:800, color: recs.market_regime.label?.includes("on") ? C.green : recs.market_regime.label?.includes("off") ? C.red : C.gold, marginBottom:8 }}>
              {(recs.market_regime.label || "").toUpperCase().replace("-"," ")}
            </div>
            <Bar pct={recs.market_regime.confidence} color={C.accent} height={4} />
            <div style={{ fontSize:10, color:C.muted, fontFamily:"'Space Mono',monospace", marginTop:4 }}>{recs.market_regime.confidence}% confidence</div>
            {recs.macro_outlook?.summary && <p style={{ fontSize:12, color:C.muted, lineHeight:1.6, marginTop:10 }}>{recs.macro_outlook.summary}</p>}
          </div>
        )}

        {/* Top picks */}
        {recs?.top_picks && Object.keys(recs.top_picks).length > 0 && (
          <div className="panel fade-up" style={{ padding:"16px 18px" }}>
            <Label text="Top Picks" />
            {Object.entries(recs.top_picks).map(([key, sym]) => {
              const r = recs.recommendations?.find(r => r.asset === sym);
              const bc = biasColor(r?.overall_bias);
              return (
                <div key={key} onClick={() => onFocus(sym)} style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
                  padding:"7px 0", borderBottom:`1px solid ${C.border}`, cursor:"pointer" }}>
                  <div>
                    <div style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace" }}>{key.replace(/_/g," ").toUpperCase()}</div>
                    <div style={{ fontWeight:800, fontSize:16, color:C.gold }}>{sym}</div>
                  </div>
                  {r && <span className="tag" style={{ background:bc+"20", color:bc }}>{biasLabel(r.overall_bias)}</span>}
                </div>
              );
            })}
          </div>
        )}

        {/* Asset mini cards */}
        {recs?.recommendations?.map(r => (
          <AssetMini key={r.asset} rec={r} onClick={() => onFocus(r.asset)} />
        ))}

        {!recs && sim.status === "idle" && (
          <div className="panel" style={{ gridColumn:"1/-1", padding:48, textAlign:"center" }}>
            <div style={{ fontSize:40, marginBottom:12 }}>🐠</div>
            <div style={{ color:C.muted, fontFamily:"'Space Mono',monospace", fontSize:12 }}>
              Configure targets above and launch a simulation to get recommendations.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function AssetMini({ rec, onClick }) {
  const bc = biasColor(rec.overall_bias);
  return (
    <div className="panel fade-up" onClick={onClick}
      style={{ padding:"14px 16px", cursor:"pointer", transition:"border-color 0.2s" }}
      onMouseEnter={e => e.currentTarget.style.borderColor = bc + "88"}
      onMouseLeave={e => e.currentTarget.style.borderColor = C.border}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:8 }}>
        <div>
          <div style={{ fontWeight:800, fontSize:18 }}>{rec.asset}</div>
          <div style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace" }}>{(rec.asset_type||"").toUpperCase()}</div>
        </div>
        <span className="tag" style={{ background:bc+"22", color:bc }}>{biasLabel(rec.overall_bias)}</span>
      </div>
      <Bar pct={rec.overall_confidence} color={confColor(rec.overall_confidence)} height={3} />
      <div style={{ fontSize:9, color:confColor(rec.overall_confidence), fontFamily:"'Space Mono',monospace", marginTop:3, marginBottom:8 }}>{rec.overall_confidence}% confidence</div>
      <div style={{ display:"flex", gap:4 }}>
        {["short","swing","long"].map(h => {
          const hz = rec.horizons?.[h];
          if (!hz) return null;
          const hc = biasColor(hz.bias);
          return (
            <div key={h} style={{ flex:1, background:hc+"11", border:`1px solid ${hc}33`, borderRadius:3, padding:"3px 0", textAlign:"center" }}>
              <div style={{ fontSize:8, color:C.muted, fontFamily:"'Space Mono',monospace" }}>{h.toUpperCase()}</div>
              <div style={{ fontSize:9, color:hc, fontWeight:700 }}>{hz.confidence}%</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Recommendations ───────────────────────────────────────────────────────────
function Recommendations({ recs, focusAsset, setFocusAsset }) {
  const [active, setActive] = useState(focusAsset);
  useEffect(() => { if (focusAsset) setActive(focusAsset); }, [focusAsset]);

  if (!recs) return <Placeholder text="No recommendations yet. Run a simulation first." />;

  const list = recs.recommendations || [];
  const rec = list.find(r => r.asset === active) || list[0];

  return (
    <div style={{ display:"grid", gridTemplateColumns:"200px 1fr", gap:16, height:"calc(100vh - 200px)" }}>
      {/* List */}
      <div className="panel" style={{ overflow:"auto", padding:8 }}>
        {list.map(r => {
          const isAct = r.asset === rec?.asset;
          const bc = biasColor(r.overall_bias);
          return (
            <div key={r.asset} onClick={() => { setActive(r.asset); setFocusAsset(r.asset); }}
              style={{ padding:"9px 10px", borderRadius:5, cursor:"pointer", marginBottom:2,
                background: isAct ? bc+"18" : "transparent", border:`1px solid ${isAct ? bc+"55" : "transparent"}`, transition:"all 0.15s" }}>
              <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                <span style={{ fontWeight:700, fontSize:13, color: isAct ? bc : C.text }}>{r.asset}</span>
                <span className="tag" style={{ background:bc+"22", color:bc, fontSize:8 }}>{biasLabel(r.overall_bias)}</span>
              </div>
              <Bar pct={r.overall_confidence} color={confColor(r.overall_confidence)} height={3} />
            </div>
          );
        })}
      </div>

      {/* Detail */}
      {rec && <AssetDetail rec={rec} />}
    </div>
  );
}

function AssetDetail({ rec }) {
  const [hz, setHz] = useState("short");
  const bc = biasColor(rec.overall_bias);
  const hData = rec.horizons?.[hz];

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:14, overflow:"auto" }}>
      {/* Header */}
      <div className="panel fade-up" style={{ padding:"20px 22px" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:16 }}>
          <div>
            <div style={{ fontSize:32, fontWeight:800 }}>{rec.asset}</div>
            <div style={{ fontSize:10, color:C.muted, fontFamily:"'Space Mono',monospace" }}>{(rec.asset_type||"").toUpperCase()}</div>
          </div>
          <div style={{ textAlign:"right" }}>
            <div style={{ fontSize:20, fontWeight:800, color:bc }}>{biasLabel(rec.overall_bias)}</div>
            <div style={{ fontSize:12, color:confColor(rec.overall_confidence), fontFamily:"'Space Mono',monospace" }}>{rec.overall_confidence}% confidence</div>
          </div>
        </div>
        <div style={{ display:"flex", gap:8 }}>
          {["short","swing","long"].map(h => {
            const hObj = rec.horizons?.[h];
            const hc = biasColor(hObj?.bias);
            return (
              <button key={h} onClick={() => setHz(h)} style={{
                flex:1, padding:"9px 6px", background: hz===h ? hc+"18" : C.surface,
                border:`1px solid ${hz===h ? hc : C.border}`, borderRadius:5, cursor:"pointer",
                color: hz===h ? hc : C.muted, fontWeight:700, fontSize:11, transition:"all 0.15s"
              }}>
                <div>{h.toUpperCase()}</div>
                <div style={{ fontSize:9, fontFamily:"'Space Mono',monospace", opacity:0.8, marginTop:2 }}>{hObj?.label || h}</div>
                {hObj && <div style={{ fontSize:9 }}>{hObj.confidence}%</div>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Horizon detail */}
      {hData && (
        <div className="panel fade-up" style={{ padding:"18px 22px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", marginBottom:12 }}>
            <Label text={`${hz.toUpperCase()} TERM — ${hData.label || ""}`} />
            <span className="tag" style={{ background:biasColor(hData.bias)+"22", color:biasColor(hData.bias) }}>
              {biasLabel(hData.bias)} · {hData.confidence}%
            </span>
          </div>
          <p style={{ fontSize:13, color:C.text, lineHeight:1.7, marginBottom:14 }}>{hData.rationale}</p>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10, marginBottom:14 }}>
            {[["Entry Zone", hData.entry_zone], ["Target", hData.target], ["Stop Loss", hData.stop_loss]].map(([lbl, val]) =>
              val ? (
                <div key={lbl} style={{ background:C.bg, borderRadius:6, padding:"10px 12px", border:`1px solid ${C.border}` }}>
                  <div style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace", marginBottom:4 }}>{lbl.toUpperCase()}</div>
                  <div style={{ fontFamily:"'Space Mono',monospace", fontSize:13, fontWeight:700, color:C.gold }}>{val}</div>
                </div>
              ) : null
            )}
          </div>
          {hData.key_triggers?.length > 0 && (
            <div>
              <Label text="Key Triggers" />
              <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                {hData.key_triggers.map((t, i) => <span key={i} className="tag" style={{ background:C.accent+"12", color:C.accent }}>{t}</span>)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Simulation insights */}
      {rec.simulation_insights && Object.keys(rec.simulation_insights).length > 0 && (
        <div className="panel fade-up" style={{ padding:"16px 22px" }}>
          <Label text="Simulation Insights" />
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
            {Object.entries(rec.simulation_insights).map(([k, v]) => v ? (
              <div key={k} style={{ background:C.bg, borderRadius:6, padding:"9px 12px", border:`1px solid ${C.border}` }}>
                <div style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace", marginBottom:3 }}>{k.replace(/_/g," ").toUpperCase()}</div>
                <div style={{ fontSize:12, color:C.text }}>{String(v)}</div>
              </div>
            ) : null)}
          </div>
        </div>
      )}

      {/* Invalidation */}
      {rec.invalidation_conditions?.length > 0 && (
        <div className="panel fade-up" style={{ padding:"14px 22px" }}>
          <Label text="⚠ Invalidation Conditions" />
          {rec.invalidation_conditions.map((c, i) => (
            <div key={i} style={{ fontSize:12, color:C.muted, padding:"4px 0", borderBottom:`1px solid ${C.border}22` }}>• {c}</div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Simulation Tab ────────────────────────────────────────────────────────────
function Simulation({ sim, history, onLoadSeed }) {
  const sc = { idle:C.muted, fetching:C.gold, compiling:C.orange, simulating:C.accent, synthesizing:C.accentDim, complete:C.green, error:C.red };
  const color = sc[sim.status] || C.muted;

  return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16 }}>
      <div className="panel" style={{ padding:"20px 22px" }}>
        <Label text="Current Status" />
        <div style={{ fontSize:24, fontWeight:800, color, marginBottom:8 }}>{(sim.status||"idle").toUpperCase()}</div>
        <div style={{ fontSize:11, color:C.muted, fontFamily:"'Space Mono',monospace", marginBottom:16 }}>{sim.message || "Ready to simulate"}</div>
        <Bar pct={sim.progress} color={`linear-gradient(90deg,${C.accent},${C.gold})`} height={6} />
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginTop:16 }}>
          {[["Agents Active", sim.agent_count?.toLocaleString() || "—"], ["Sim ID", sim.simulation_id?.slice(-8) || "—"],
            ["Started", sim.started_at ? new Date(sim.started_at).toLocaleTimeString() : "—"],
            ["Last Complete", sim.last_run ? new Date(sim.last_run).toLocaleDateString() : "—"]].map(([lbl, val]) => (
            <div key={lbl} style={{ background:C.bg, borderRadius:6, padding:"9px 12px", border:`1px solid ${C.border}` }}>
              <div style={{ fontSize:9, color:C.muted, fontFamily:"'Space Mono',monospace", marginBottom:3 }}>{lbl.toUpperCase()}</div>
              <div style={{ fontFamily:"'Space Mono',monospace", fontSize:13, color:C.gold }}>{val}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="panel" style={{ padding:"20px 22px", overflow:"auto" }}>
        <Label text="Simulation History" />
        {history.length === 0 ? <Placeholder text="No history yet" /> :
          history.map(h => {
            const t = (() => { try { return JSON.parse(h.targets).join(", "); } catch { return h.targets; } })();
            return (
              <div key={h.id} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"9px 0", borderBottom:`1px solid ${C.border}` }}>
                <div>
                  <div style={{ fontFamily:"'Space Mono',monospace", fontSize:11 }}>{t}</div>
                  <div style={{ fontSize:10, color:C.muted, fontFamily:"'Space Mono',monospace", marginTop:2 }}>{new Date(h.timestamp).toLocaleString()}</div>
                </div>
                <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                  <span className="tag" style={{ background: h.status==="complete" ? C.green+"20" : C.red+"20", color: h.status==="complete" ? C.green : C.red }}>{h.status}</span>
                  <button onClick={() => onLoadSeed(h.id)} style={{ background:"transparent", border:`1px solid ${C.border}`, borderRadius:3, color:C.muted, cursor:"pointer", fontSize:9, padding:"3px 8px", fontFamily:"'Space Mono',monospace" }}>SEED</button>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}

// ── Seed Tab ──────────────────────────────────────────────────────────────────
function Seed({ doc, simId }) {
  return (
    <div className="panel" style={{ padding:"18px 22px", height:"calc(100vh - 190px)", overflow:"auto" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14 }}>
        <Label text={`World State Brief ${simId ? `(${simId})` : ""}`} />
        {doc && <button onClick={() => navigator.clipboard.writeText(doc)} style={{ background:C.surface, border:`1px solid ${C.border}`, borderRadius:4, color:C.muted, cursor:"pointer", fontSize:10, padding:"4px 12px", fontFamily:"'Space Mono',monospace" }}>COPY</button>}
      </div>
      {doc
        ? <pre style={{ fontFamily:"'Space Mono',monospace", fontSize:11, color:C.text, lineHeight:1.8, whiteSpace:"pre-wrap", wordBreak:"break-word" }}>{doc}</pre>
        : <Placeholder text="No seed document loaded. Run a simulation first, then click SEED in history." />}
    </div>
  );
}

function Placeholder({ text }) {
  return <div style={{ color:C.muted, fontFamily:"'Space Mono',monospace", fontSize:12, textAlign:"center", padding:32 }}>{text}</div>;
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROI SIMULATOR TAB
// ═══════════════════════════════════════════════════════════════════════════════

const RISK_PROFILES = {
  conservative: { label: "Conservative 🛡️", desc: "Slow and steady. Less risk, smaller but more predictable gains.", multiplier: 0.5, color: "#4FC3F7" },
  moderate:     { label: "Moderate ⚖️",     desc: "Balanced approach. Medium risk for medium reward.", multiplier: 1.0, color: C.gold },
  aggressive:   { label: "Aggressive 🚀",   desc: "Higher risk, higher potential reward. Be ready for big swings.", multiplier: 1.6, color: C.orange },
};

const PRESETS = [
  { label: "$25",   value: 25 },
  { label: "$50",   value: 50 },
  { label: "$100",  value: 100 },
  { label: "$250",  value: 250 },
  { label: "$500",  value: 500 },
  { label: "$1,000", value: 1000 },
];

// Plain-English explanations for beginners
const PLAIN_ENGLISH = {
  strong_buy:  { emoji: "🟢", short: "Strong signal to buy", explain: "The simulation is very confident this will go up. Good time to consider buying." },
  buy:         { emoji: "🟩", short: "Looks good to buy",    explain: "More signs pointing up than down. A reasonable time to buy." },
  neutral:     { emoji: "🟡", short: "Too early to tell",    explain: "The market is undecided right now. Consider waiting for a clearer signal." },
  sell:        { emoji: "🟧", short: "Caution advised",      explain: "More signs pointing down. If you own this, consider holding off buying more." },
  strong_sell: { emoji: "🔴", short: "Not a good time",      explain: "Strong signals this may drop. Avoid buying until signals improve." },
  bullish:     { emoji: "🟢", short: "Trending upward",      explain: "Price momentum is moving in a positive direction." },
  bearish:     { emoji: "🔴", short: "Trending downward",    explain: "Price momentum is moving in a negative direction." },
};

// Scenario projections based on bias + confidence + risk profile
function projectScenarios(amount, asset, rec, riskProfile, priceNow) {
  if (!amount || amount <= 0) return null;

  const conf = (rec?.confidence || 40) / 100;
  const mult = RISK_PROFILES[riskProfile]?.multiplier || 1;
  const bias = rec?.bias || "neutral";

  // Base expected move per horizon (rough market averages, adjusted by confidence + bias)
  const directionSign = ["strong_buy","buy","bullish"].includes(bias) ? 1 : ["strong_sell","sell","bearish"].includes(bias) ? -1 : 0;

  const baseRates = {
    short: { bull: 0.05, bear: -0.04, base: 0.01 },   // 1-7 days
    swing: { bull: 0.15, bear: -0.12, base: 0.04 },   // 1-6 weeks
    long:  { bull: 0.45, bear: -0.30, base: 0.12 },   // 3-12 months
  };

  const results = {};
  for (const [h, rates] of Object.entries(baseRates)) {
    const expectedRate = directionSign > 0 ? rates.bull * conf * mult
                       : directionSign < 0 ? rates.bear * conf * mult
                       : rates.base;

    const worst  = amount * (1 + (expectedRate * 0.3 - Math.abs(expectedRate) * 0.8));
    const likely = amount * (1 + expectedRate);
    const best   = amount * (1 + (expectedRate * 1.8));

    // Shares you'd own
    const shares = priceNow ? amount / priceNow : null;

    results[h] = {
      invested: amount,
      worst:    Math.max(0, worst),
      likely,
      best,
      gain_likely: likely - amount,
      pct_likely:  ((likely - amount) / amount) * 100,
      shares,
      price_target_likely: shares && priceNow ? (likely / shares) : null,
    };
  }
  return results;
}

export function ROISimulator({ recs, market }) {
  const [amount, setAmount] = useState(100);
  const [customAmount, setCustomAmount] = useState("");
  const [selectedAsset, setSelectedAsset] = useState(null);
  const [riskProfile, setRiskProfile] = useState("moderate");
  const [roiData, setRoiData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeHorizon, setActiveHorizon] = useState("swing");

  // Build asset list from recs + market
  const assets = (() => {
    const list = [];
    const recMap = {};
    if (Array.isArray(recs?.recommendations)) {
      recs.recommendations.forEach(r => { recMap[r.asset] = r; });
    }
    if (Array.isArray(market)) {
      market.forEach(m => {
        list.push({
          symbol: m.symbol,
          price: m.price,
          change_pct: m.change_pct,
          direction: m.direction,
          rec: recMap[m.symbol] || null,
        });
      });
    }
    return list;
  })();

  const selected = assets.find(a => a.symbol === selectedAsset) || assets[0];
  const rec = selected?.rec;
  const bias = rec?.overall_bias || rec?.bias || "neutral";
  const pe = PLAIN_ENGLISH[bias] || PLAIN_ENGLISH.neutral;
  const conf = rec?.overall_confidence || 0;
  const hRec = rec?.horizons?.[activeHorizon];

  const effectiveAmount = customAmount !== "" ? parseFloat(customAmount) || 0 : amount;

  const scenarios = selected && effectiveAmount > 0
    ? projectScenarios(effectiveAmount, selected.symbol, { bias, confidence: conf }, riskProfile, selected.price)
    : null;

  const s = scenarios?.[activeHorizon];

  const fmt = (n) => n == null ? "—" : `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const fmtPct = (n) => n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;

  const horizonLabels = { short: "1–7 Days", swing: "1–6 Weeks", long: "3–12 Months" };

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16, maxWidth:900, margin:"0 auto" }}>

      {/* Beginner banner */}
      <div style={{ background:`linear-gradient(135deg, ${C.accent}15, ${C.gold}10)`, border:`1px solid ${C.accent}33`, borderRadius:8, padding:"14px 18px" }}>
        <div style={{ fontWeight:800, fontSize:15, marginBottom:4 }}>💡 How to use this simulator</div>
        <div style={{ fontSize:13, color:C.muted, lineHeight:1.7 }}>
          Pick an asset, enter how much you want to invest, choose your risk comfort level, and see what the simulation predicts could happen to your money.
          These are <strong style={{ color:C.gold }}>estimates only</strong> — not guarantees. Use this to understand your options, not as financial advice.
        </div>
      </div>

      {/* Step 1: Pick asset */}
      <div className="panel" style={{ padding:"18px 20px" }}>
        <div style={{ fontSize:13, fontWeight:800, marginBottom:12, color:C.accent }}>STEP 1 — Pick what you want to invest in</div>
        {assets.length === 0 ? (
          <div style={{ color:C.muted, fontSize:12 }}>Run a simulation first to get asset data.</div>
        ) : (
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(130px,1fr))", gap:8 }}>
            {assets.map(a => {
              const isSelected = a.symbol === (selected?.symbol);
              const ab = a.rec?.overall_bias || "neutral";
              const ac = biasColor(ab);
              return (
                <div key={a.symbol} onClick={() => setSelectedAsset(a.symbol)}
                  style={{ padding:"10px 12px", borderRadius:6, cursor:"pointer", border:`1px solid ${isSelected ? ac : C.border}`,
                    background: isSelected ? ac+"15" : C.bg, transition:"all 0.15s" }}>
                  <div style={{ fontWeight:800, fontSize:15, marginBottom:2 }}>{a.symbol}</div>
                  <div style={{ fontSize:11, color:C.muted, marginBottom:4 }}>
                    {a.price != null ? `$${Number(a.price).toLocaleString()}` : "—"}
                    {a.change_pct != null && <span style={{ color: a.direction==="up" ? C.green : C.red, marginLeft:4 }}>
                      {a.direction==="up"?"▲":"▼"}{Math.abs(a.change_pct).toFixed(1)}%
                    </span>}
                  </div>
                  {a.rec && <span className="tag" style={{ background:ac+"22", color:ac, fontSize:8 }}>{biasLabel(ab)}</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {selected && (
        <>
          {/* Signal explanation */}
          <div style={{ background: biasColor(bias)+"12", border:`1px solid ${biasColor(bias)}33`, borderRadius:8, padding:"14px 18px", display:"flex", gap:14, alignItems:"flex-start" }}>
            <span style={{ fontSize:28 }}>{pe.emoji}</span>
            <div>
              <div style={{ fontWeight:800, fontSize:14, color: biasColor(bias), marginBottom:4 }}>{pe.short} — {selected.symbol}</div>
              <div style={{ fontSize:13, color:C.muted, lineHeight:1.6 }}>{pe.explain}</div>
              {conf > 0 && (
                <div style={{ marginTop:8 }}>
                  <div style={{ fontSize:11, color:C.muted, marginBottom:4 }}>Simulation confidence: <strong style={{ color: confColor(conf) }}>{conf}%</strong></div>
                  <Bar pct={conf} color={confColor(conf)} height={4} />
                </div>
              )}
              {hRec?.rationale && (
                <div style={{ marginTop:10, fontSize:12, color:C.muted, borderTop:`1px solid ${C.border}`, paddingTop:10 }}>
                  <strong style={{ color:C.text }}>What the simulation says: </strong>{hRec.rationale}
                </div>
              )}
            </div>
          </div>

          {/* Step 2: Amount */}
          <div className="panel" style={{ padding:"18px 20px" }}>
            <div style={{ fontSize:13, fontWeight:800, marginBottom:12, color:C.accent }}>STEP 2 — How much do you want to invest?</div>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:12 }}>
              {PRESETS.map(p => (
                <button key={p.value} onClick={() => { setAmount(p.value); setCustomAmount(""); }}
                  style={{ padding:"8px 14px", borderRadius:5, cursor:"pointer", fontWeight:700, fontSize:12,
                    background: amount===p.value && customAmount==="" ? C.accent : C.bg,
                    border:`1px solid ${amount===p.value && customAmount==="" ? C.accent : C.border}`,
                    color: amount===p.value && customAmount==="" ? C.bg : C.text, transition:"all 0.15s" }}>
                  {p.label}
                </button>
              ))}
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <span style={{ fontSize:13, color:C.muted }}>Or type your own:</span>
              <div style={{ position:"relative", display:"flex", alignItems:"center" }}>
                <span style={{ position:"absolute", left:10, color:C.gold, fontWeight:800, fontFamily:"'Space Mono',monospace" }}>$</span>
                <input type="number" min="1" placeholder="0"
                  value={customAmount}
                  onChange={e => setCustomAmount(e.target.value)}
                  style={{ padding:"8px 10px 8px 22px", background:C.bg, border:`1px solid ${customAmount ? C.gold : C.border}`,
                    borderRadius:5, color:C.text, fontFamily:"'Space Mono',monospace", fontSize:13, width:120, outline:"none" }} />
              </div>
              {selected.price && effectiveAmount > 0 && (
                <span style={{ fontSize:12, color:C.muted, fontFamily:"'Space Mono',monospace" }}>
                  = ~{(effectiveAmount / selected.price).toFixed(selected.price > 100 ? 6 : 4)} {selected.symbol}
                </span>
              )}
            </div>
            <div style={{ marginTop:10, fontSize:12, color:C.muted }}>
              💡 <strong>Not sure how much?</strong> Starting with <strong style={{ color:C.gold }}>$50–$100</strong> is a common way beginners test the waters without risking too much.
            </div>
          </div>

          {/* Step 3: Risk */}
          <div className="panel" style={{ padding:"18px 20px" }}>
            <div style={{ fontSize:13, fontWeight:800, marginBottom:4, color:C.accent }}>STEP 3 — What's your risk comfort level?</div>
            <div style={{ fontSize:12, color:C.muted, marginBottom:12 }}>Higher risk = bigger potential gains AND bigger potential losses.</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10 }}>
              {Object.entries(RISK_PROFILES).map(([key, p]) => (
                <div key={key} onClick={() => setRiskProfile(key)}
                  style={{ padding:"12px 14px", borderRadius:6, cursor:"pointer", border:`1px solid ${riskProfile===key ? p.color : C.border}`,
                    background: riskProfile===key ? p.color+"15" : C.bg, transition:"all 0.15s" }}>
                  <div style={{ fontWeight:800, fontSize:13, color: riskProfile===key ? p.color : C.text, marginBottom:4 }}>{p.label}</div>
                  <div style={{ fontSize:11, color:C.muted, lineHeight:1.5 }}>{p.desc}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Step 4: Horizon */}
          <div className="panel" style={{ padding:"18px 20px" }}>
            <div style={{ fontSize:13, fontWeight:800, marginBottom:4, color:C.accent }}>STEP 4 — How long are you willing to wait?</div>
            <div style={{ fontSize:12, color:C.muted, marginBottom:12 }}>Longer time = more time for your investment to grow (or recover from dips).</div>
            <div style={{ display:"flex", gap:10 }}>
              {Object.entries(horizonLabels).map(([key, label]) => (
                <button key={key} onClick={() => setActiveHorizon(key)}
                  style={{ flex:1, padding:"10px 8px", borderRadius:5, cursor:"pointer", fontWeight:700, fontSize:12,
                    background: activeHorizon===key ? C.accent+"18" : C.bg,
                    border:`1px solid ${activeHorizon===key ? C.accent : C.border}`,
                    color: activeHorizon===key ? C.accent : C.muted, transition:"all 0.15s" }}>
                  <div>{label}</div>
                  <div style={{ fontSize:10, color:C.muted, fontWeight:400, marginTop:2 }}>
                    {key==="short" ? "Quick trade" : key==="swing" ? "Medium hold" : "Long-term hold"}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Results */}
          {s && (
            <div className="panel fade-up" style={{ padding:"20px 22px" }}>
              <div style={{ fontSize:13, fontWeight:800, marginBottom:4, color:C.accent }}>📊 YOUR PROJECTED OUTCOMES</div>
              <div style={{ fontSize:12, color:C.muted, marginBottom:18 }}>
                Based on a <strong style={{ color:C.text }}>{fmt(effectiveAmount)}</strong> investment in <strong style={{ color:C.text }}>{selected.symbol}</strong> held for <strong style={{ color:C.text }}>{horizonLabels[activeHorizon]}</strong> with a <strong style={{ color:RISK_PROFILES[riskProfile].color }}>{RISK_PROFILES[riskProfile].label}</strong> approach.
              </div>

              {/* 3 scenario cards */}
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12, marginBottom:20 }}>
                {[
                  { label:"😬 Worst Case", sublabel:"Things go wrong", value:s.worst,  color:C.red,    bg:C.red+"12"    },
                  { label:"📈 Likely Case", sublabel:"Based on simulation", value:s.likely, color:C.gold,  bg:C.gold+"12"   },
                  { label:"🚀 Best Case",   sublabel:"Everything goes right", value:s.best,   color:C.green, bg:C.green+"12"  },
                ].map(card => {
                  const gain = card.value - effectiveAmount;
                  const pct = (gain / effectiveAmount) * 100;
                  return (
                    <div key={card.label} style={{ background:card.bg, border:`1px solid ${card.color}33`, borderRadius:8, padding:"14px 16px" }}>
                      <div style={{ fontSize:12, fontWeight:800, color:card.color, marginBottom:2 }}>{card.label}</div>
                      <div style={{ fontSize:10, color:C.muted, marginBottom:10 }}>{card.sublabel}</div>
                      <div style={{ fontSize:22, fontWeight:800, color:card.color, fontFamily:"'Space Mono',monospace" }}>{fmt(card.value)}</div>
                      <div style={{ fontSize:12, color:card.color, fontFamily:"'Space Mono',monospace", marginTop:2 }}>
                        {gain >= 0 ? "+" : ""}{fmt(gain)} ({fmtPct(pct)})
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Plain English summary */}
              <div style={{ background:C.bg, borderRadius:8, padding:"14px 16px", border:`1px solid ${C.border}`, marginBottom:16 }}>
                <div style={{ fontWeight:800, fontSize:13, marginBottom:8 }}>🗣️ In plain English:</div>
                <div style={{ fontSize:13, color:C.muted, lineHeight:1.8 }}>
                  If you invest <strong style={{ color:C.text }}>{fmt(effectiveAmount)}</strong> in <strong style={{ color:C.text }}>{selected.symbol}</strong> today
                  {s.shares && <span> (you'd own about <strong style={{ color:C.gold }}>{s.shares.toFixed(selected.price > 100 ? 6 : 4)} {selected.symbol}</strong>)</span>},
                  the simulation suggests that over <strong style={{ color:C.text }}>{horizonLabels[activeHorizon]}</strong>:
                  <ul style={{ marginTop:8, paddingLeft:20 }}>
                    <li>In a <strong style={{ color:C.green }}>good scenario</strong>, you could end up with <strong style={{ color:C.green }}>{fmt(s.best)}</strong> — a gain of {fmtPct(((s.best - effectiveAmount)/effectiveAmount)*100)}.</li>
                    <li>In a <strong style={{ color:C.gold }}>typical scenario</strong>, you might end up with <strong style={{ color:C.gold }}>{fmt(s.likely)}</strong> ({fmtPct(s.pct_likely)}).</li>
                    <li>In a <strong style={{ color:C.red }}>bad scenario</strong>, you could be left with <strong style={{ color:C.red }}>{fmt(s.worst)}</strong>.</li>
                  </ul>
                </div>
              </div>

              {/* Action guidance */}
              <div style={{ background: biasColor(bias)+"10", border:`1px solid ${biasColor(bias)}30`, borderRadius:8, padding:"14px 16px", marginBottom:16 }}>
                <div style={{ fontWeight:800, fontSize:13, marginBottom:8, color: biasColor(bias) }}>✅ What you could do:</div>
                <ActionGuidance bias={bias} asset={selected.symbol} amount={effectiveAmount} horizon={activeHorizon} hRec={hRec} price={selected.price} />
              </div>

              {/* Where to buy */}
              <div style={{ background:C.surface, borderRadius:8, padding:"14px 16px", border:`1px solid ${C.border}` }}>
                <div style={{ fontWeight:800, fontSize:13, marginBottom:8 }}>🏦 Where can I actually buy this?</div>
                <WhereToBuy symbol={selected.symbol} />
              </div>
            </div>
          )}

          {/* Disclaimer */}
          <div style={{ textAlign:"center", fontSize:11, color:C.muted, fontFamily:"'Space Mono',monospace", padding:"8px 0" }}>
            ⚠ Projections are estimates based on simulation data. Past performance does not guarantee future results.<br />
            This is not financial advice. Only invest what you can afford to lose.
          </div>
        </>
      )}
    </div>
  );
}

function ActionGuidance({ bias, asset, amount, horizon, hRec, price }) {
  const isPositive = ["strong_buy","buy","bullish"].includes(bias);
  const isNegative = ["strong_sell","sell","bearish"].includes(bias);
  const entry = hRec?.entry_zone;
  const target = hRec?.target;
  const stop = hRec?.stop_loss;

  if (isPositive) return (
    <div style={{ fontSize:13, color:C.muted, lineHeight:1.8 }}>
      <p>The simulation leans <strong style={{ color:C.green }}>positive</strong> for {asset}. Here's one way to approach it:</p>
      <ul style={{ paddingLeft:20, marginTop:6 }}>
        {entry && <li><strong style={{ color:C.text }}>Consider buying around:</strong> <span style={{ color:C.gold, fontFamily:"'Space Mono',monospace" }}>{entry}</span></li>}
        {target && <li><strong style={{ color:C.text }}>Consider taking profit around:</strong> <span style={{ color:C.green, fontFamily:"'Space Mono',monospace" }}>{target}</span> — that's when you'd sell to lock in gains.</li>}
        {stop && <li><strong style={{ color:C.text }}>Consider cutting losses if it drops to:</strong> <span style={{ color:C.red, fontFamily:"'Space Mono',monospace" }}>{stop}</span> — this limits how much you can lose.</li>}
        <li>Start small (like {amount <= 100 ? `$${amount}` : "$100"}) to get comfortable before adding more.</li>
      </ul>
    </div>
  );

  if (isNegative) return (
    <div style={{ fontSize:13, color:C.muted, lineHeight:1.8 }}>
      <p>The simulation leans <strong style={{ color:C.red }}>negative</strong> for {asset} right now.</p>
      <ul style={{ paddingLeft:20, marginTop:6 }}>
        <li>This may <strong style={{ color:C.text }}>not be the best time to buy</strong> — consider waiting for signals to improve.</li>
        <li>If you already own {asset}, consider whether you want to hold or reduce your position.</li>
        <li>Keep an eye on it and re-run the simulation in a few days to see if the outlook changes.</li>
      </ul>
    </div>
  );

  return (
    <div style={{ fontSize:13, color:C.muted, lineHeight:1.8 }}>
      <p>The simulation is <strong style={{ color:C.gold }}>undecided</strong> on {asset} right now.</p>
      <ul style={{ paddingLeft:20, marginTop:6 }}>
        <li>This is often a good time to <strong style={{ color:C.text }}>wait and watch</strong> rather than jump in.</li>
        <li>Consider setting a small alert and revisiting in a few days.</li>
        <li>If you do buy, keep the amount small until the signal clears up.</li>
      </ul>
    </div>
  );
}

function WhereToBuy({ symbol }) {
  const isCrypto = ["BTC","ETH","SOL","XRP","DOGE","ADA","AAPL"].includes(symbol) && !["AAPL","NVDA","MSFT","GOOGL","AMZN","TSLA","SPY","QQQ","META","AMD","PLTR","COIN"].includes(symbol);
  const cryptoAssets = ["BTC","ETH","SOL","XRP","DOGE","ADA"];
  const isActuallyCrypto = cryptoAssets.includes(symbol);

  const platforms = isActuallyCrypto ? [
    { name:"Coinbase",  desc:"Beginner-friendly. Easy to use.", url:"https://coinbase.com", tag:"Beginner" },
    { name:"Kraken",    desc:"Low fees. Good for small amounts.", url:"https://kraken.com", tag:"Low Fees" },
    { name:"Robinhood", desc:"Commission-free. Also has stocks.", url:"https://robinhood.com", tag:"Free trades" },
  ] : [
    { name:"Robinhood",  desc:"Commission-free stock trading. Great for beginners.", url:"https://robinhood.com", tag:"Beginner" },
    { name:"Fidelity",   desc:"Trusted broker. No account minimums.", url:"https://fidelity.com", tag:"Trusted" },
    { name:"Webull",     desc:"Free trades. Good research tools.", url:"https://webull.com", tag:"Free trades" },
  ];

  return (
    <div>
      <div style={{ display:"flex", gap:10, flexWrap:"wrap" }}>
        {platforms.map(p => (
          <div key={p.name} style={{ flex:1, minWidth:160, background:C.bg, borderRadius:6, padding:"10px 12px", border:`1px solid ${C.border}` }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:4 }}>
              <span style={{ fontWeight:800, fontSize:13 }}>{p.name}</span>
              <span className="tag" style={{ background:C.accent+"15", color:C.accent, fontSize:8 }}>{p.tag}</span>
            </div>
            <div style={{ fontSize:11, color:C.muted, marginBottom:6 }}>{p.desc}</div>
            <a href={p.url} target="_blank" rel="noopener noreferrer"
              style={{ fontSize:10, color:C.accent, fontFamily:"'Space Mono',monospace", textDecoration:"none" }}>
              Visit {p.name} →
            </a>
          </div>
        ))}
      </div>
      <div style={{ fontSize:11, color:C.muted, marginTop:10 }}>
        💡 <strong>Tip for beginners:</strong> Start with fractional shares — most platforms let you buy $10 worth of any stock or crypto, you don't need to buy a whole share.
      </div>
    </div>
  );
}
