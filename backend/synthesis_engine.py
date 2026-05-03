"""
FinFish Synthesis Engine
Uses Claude API to synthesize MiroFish simulation results into
actionable trade recommendations with confidence scores.
"""

import json
import os
from datetime import datetime
from typing import Dict, Any, List

import anthropic


CLAUDE_MODEL = os.environ.get("CLAUDE_MODEL", "claude-sonnet-4-6")

SYNTHESIS_SYSTEM_PROMPT = """You are FinFish's elite market synthesis engine. You receive:
1. Raw output from a MiroFish multi-agent swarm simulation of a digital market world
2. Real-time market data (prices, RSI, volatility, macro indicators)
3. Current news and sentiment data

Your job is to synthesize all three layers into high-quality trade recommendations.

CRITICAL OUTPUT RULES:
- Respond ONLY with valid JSON. No markdown, no preamble, no backticks.
- Be analytically rigorous. Cite specific simulation behaviors and data points.
- Confidence scores must reflect genuine uncertainty - never output 90%+ unless extraordinarily clear.
- Mark everything as FOR RESEARCH PURPOSES ONLY.

OUTPUT JSON STRUCTURE:
{
  "generated_at": "ISO timestamp",
  "disclaimer": "For research purposes only. Not financial advice.",
  "market_regime": {
    "label": "risk-on | risk-off | neutral | transitional",
    "confidence": 0-100,
    "key_drivers": ["driver1", "driver2"]
  },
  "macro_outlook": {
    "summary": "2-3 sentence narrative",
    "key_risks": ["risk1", "risk2"],
    "tailwinds": ["tailwind1", "tailwind2"]
  },
  "recommendations": [
    {
      "asset": "SYMBOL",
      "asset_type": "crypto | stock | etf",
      "overall_bias": "strong_buy | buy | neutral | sell | strong_sell",
      "overall_confidence": 0-100,
      "horizons": {
        "short": {
          "label": "1-7 days",
          "bias": "bullish | bearish | neutral",
          "confidence": 0-100,
          "rationale": "specific reasoning",
          "entry_zone": "price or price range",
          "target": "price target",
          "stop_loss": "risk management level",
          "key_triggers": ["catalyst1", "catalyst2"]
        },
        "swing": {
          "label": "1-6 weeks",
          "bias": "bullish | bearish | neutral",
          "confidence": 0-100,
          "rationale": "...",
          "entry_zone": "...",
          "target": "...",
          "stop_loss": "...",
          "key_triggers": ["..."]
        },
        "long": {
          "label": "3-12 months",
          "bias": "bullish | bearish | neutral",
          "confidence": 0-100,
          "rationale": "...",
          "entry_zone": "...",
          "target": "...",
          "stop_loss": "...",
          "key_triggers": ["..."]
        }
      },
      "simulation_insights": {
        "dominant_agent_behavior": "description",
        "sentiment_cascade_risk": "low | medium | high",
        "whale_signal": "accumulating | distributing | neutral | unknown",
        "narrative_risk": "what narrative could destroy this thesis"
      },
      "correlated_assets": ["asset1", "asset2"],
      "invalidation_conditions": ["condition1", "condition2"]
    }
  ],
  "top_picks": {
    "best_short_term": "SYMBOL",
    "best_swing": "SYMBOL",
    "best_long_term": "SYMBOL",
    "highest_risk_reward": "SYMBOL"
  },
  "watch_list": ["assets to monitor but not act on yet"],
  "avoid_list": [{"asset": "SYMBOL", "reason": "..."}]
}"""


class SynthesisEngine:

    def __init__(self):
        self._client = anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY", ""))

    def synthesize(
        self,
        sim_result: Dict[str, Any],
        world_data: Dict[str, Any],
        targets: List[str],
        horizons: List[str]
    ) -> Dict[str, Any]:
        """Send simulation + market data to Claude for synthesis"""
        prompt = self._build_prompt(sim_result, world_data, targets, horizons)
        raw_text = ""

        try:
            print("[Synthesis] Calling Claude API...")
            response = self._client.messages.create(
                model=CLAUDE_MODEL,
                max_tokens=4000,
                system=SYNTHESIS_SYSTEM_PROMPT,
                messages=[{"role": "user", "content": prompt}]
            )

            # Handle both proper SDK response and raw SSE stream (from proxies)
            if isinstance(response, str):
                raw_text = self._parse_sse(response)
            else:
                raw_text = response.content[0].text

            clean = raw_text.strip()
            # Strip markdown code fences Claude sometimes wraps JSON in
            if clean.startswith("```"):
                lines = clean.splitlines()
                # Drop opening fence (```json or ```) and closing fence
                start = 1
                end = len(lines)
                if lines[-1].strip() == "```":
                    end = len(lines) - 1
                clean = "\n".join(lines[start:end]).strip()

            recommendations = json.loads(clean)
            recommendations["synthesis_source"] = "claude"
            recommendations["simulation_source"] = sim_result.get("source", "unknown")
            return recommendations

        except json.JSONDecodeError as e:
            print(f"[Synthesis] JSON parse error: {e}")
            print(f"[Synthesis] Raw (first 800 chars): {raw_text[:800]}")
            return self._fallback_recommendations(world_data, targets)
        except Exception as e:
            print(f"[Synthesis] Error: {e}")
            return self._fallback_recommendations(world_data, targets)

    @staticmethod
    def _parse_sse(sse_text: str) -> str:
        """Parse a raw SSE stream string into concatenated text content."""
        import json
        chunks = []
        lines = sse_text.strip().split("\n")
        for i, line in enumerate(lines):
            line = line.strip()
            if line.startswith("data: "):
                payload = line[6:]
                if payload == "[DONE]":
                    continue
                try:
                    data = json.loads(payload)
                    # content_block_start may have initial text
                    if data.get("type") == "content_block_start":
                        cb = data.get("content_block", {})
                        if cb.get("type") == "text" and cb.get("text"):
                            chunks.append(cb["text"])
                    # content_block_delta has incremental text
                    if data.get("type") == "content_block_delta":
                        delta = data.get("delta", {})
                        if delta.get("type") in ("text", "text_delta"):
                            chunks.append(delta.get("text", ""))
                except json.JSONDecodeError:
                    pass
        return "".join(chunks)

    def _build_prompt(self, sim_result, world_data, targets, horizons) -> str:
        prices = world_data.get("prices", {})
        macro  = world_data.get("macro",  {})
        fg     = world_data.get("fear_greed", {})

        market_snapshot = []
        for sym in targets:
            d = prices.get(sym, {})
            if d and not d.get("error"):
                market_snapshot.append(
                    f"{sym}: ${d.get('current_price', '?')} | "
                    f"Trend: {d.get('trend', '?')} ({d.get('trend_strength_pct', 0):.1f}% vs MA20) | "
                    f"RSI: {d.get('rsi_14', '?')} | "
                    f"Volatility: {d.get('volatility_30d', '?')}"
                )

        macro_snapshot = []
        for k, v in macro.items():
            if v.get("value"):
                macro_snapshot.append(f"{k}: {v['value']} ({v.get('change_pct_1d', 0):+.2f}% today)")

        news_headlines = []
        for source, articles in world_data.get("news", {}).items():
            for a in articles[:2]:
                if a.get("title") and not a.get("error"):
                    news_headlines.append(f"[{source}] {a['title']}")
        headlines_str = "\n".join(news_headlines[:15])

        sim_source = sim_result.get("source", "unknown")
        sim_note = ""
        if sim_source == "mock":
            sim_note = "\nNOTE: MiroFish not connected - base synthesis on market data and macro analysis alone."

        return f"""
## MIROFISH SIMULATION RESULTS
Source: {sim_source}{sim_note}
Simulation ID: {sim_result.get('simulation_id', 'N/A')}

{json.dumps(sim_result.get('agent_behaviors', sim_result.get('raw', {})), indent=2)[:3000]}

---

## MARKET DATA SNAPSHOT
Targets: {', '.join(targets)}
Horizons requested: {', '.join(horizons)}

### Asset Metrics:
{chr(10).join(market_snapshot)}

### Macro Indicators:
{chr(10).join(macro_snapshot)}

### Fear & Greed Index:
Current: {fg.get('current_value', 'N/A')}/100 - {fg.get('current_label', 'N/A')}
7-Day Average: {fg.get('week_average', 'N/A')}
Trend: {fg.get('trend', 'N/A')}

### Latest Headlines:
{headlines_str}

---
Synthesize the above into comprehensive trade recommendations for all targets across all horizons.
Return ONLY valid JSON matching the specified structure.
"""

    def _fallback_recommendations(self, world_data, targets) -> Dict[str, Any]:
        """Minimal fallback if Claude synthesis fails"""
        return {
            "generated_at": datetime.utcnow().isoformat(),
            "disclaimer": "For research purposes only. Not financial advice.",
            "synthesis_source": "fallback",
            "error": "Full synthesis unavailable - check API connection",
            "market_regime": {"label": "unknown", "confidence": 0, "key_drivers": []},
            "macro_outlook": {"summary": "Data fetched but synthesis failed.", "key_risks": [], "tailwinds": []},
            "recommendations": [
                {
                    "asset": sym,
                    "asset_type": "crypto" if sym in ["BTC", "ETH", "SOL", "XRP", "DOGE", "ADA"] else "stock",
                    "overall_bias": "neutral",
                    "overall_confidence": 0,
                    "horizons": {
                        h: {"label": h, "bias": "neutral", "confidence": 0, "rationale": "Synthesis unavailable"}
                        for h in ["short", "swing", "long"]
                    },
                    "simulation_insights": {},
                    "correlated_assets": [],
                    "invalidation_conditions": []
                }
                for sym in targets
            ],
            "top_picks": {},
            "watch_list": [],
            "avoid_list": [],
        }
