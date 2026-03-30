"""
FinFish Data Pipeline
Fetches and compiles multi-layer world state data for MiroFish seed generation
Uses individual Ticker calls with retry logic — compatible with all yfinance versions
"""

import yfinance as yf
import feedparser
import requests
import json
import time
import random
from datetime import datetime, timedelta
from typing import List, Dict, Any

# ─── Ticker mapping ───────────────────────────────────────────────────────────
TICKER_MAP = {
    "BTC": "BTC-USD", "ETH": "ETH-USD", "SOL": "SOL-USD",
    "XRP": "XRP-USD", "DOGE": "DOGE-USD", "ADA": "ADA-USD",
    "AAPL": "AAPL", "NVDA": "NVDA", "MSFT": "MSFT",
    "GOOGL": "GOOGL", "AMZN": "AMZN", "TSLA": "TSLA",
    "SPY": "SPY", "QQQ": "QQQ", "META": "META",
    "AMD": "AMD", "PLTR": "PLTR", "COIN": "COIN",
}

# ─── RSS Feeds ────────────────────────────────────────────────────────────────
NEWS_FEEDS = {
    "CoinDesk":       "https://www.coindesk.com/arc/outboundfeeds/rss/",
    "CoinTelegraph":  "https://cointelegraph.com/rss",
    "Yahoo Finance":  "https://finance.yahoo.com/news/rssindex",
    "Reuters Biz":    "https://feeds.reuters.com/reuters/businessNews",
    "CNBC Markets":   "https://feeds.content.dowjones.io/public/rss/mktw_realtimeheadlines",
}

FEAR_GREED_URL = "https://api.alternative.me/fng/?limit=7"

# Macro proxies via yfinance
MACRO_TICKERS = {
    "VIX":   "^VIX",
    "DXY":   "DX-Y.NYB",
    "US10Y": "^TNX",
    "GOLD":  "GC=F",
    "OIL":   "CL=F",
    "SP500": "^GSPC",
}

# ─── Cache — avoids hammering Yahoo Finance ───────────────────────────────────
_cache: Dict[str, Any] = {}
CACHE_TTL = 300  # 5 minutes


def _cached(key: str, fn, ttl=CACHE_TTL):
    entry = _cache.get(key)
    if entry and (time.time() - entry["ts"]) < ttl:
        return entry["data"]
    result = fn()
    _cache[key] = {"ts": time.time(), "data": result}
    return result


def _fetch_ticker_safe(symbol: str, period="5d") -> Any:
    """Fetch ticker history with retries and proper headers"""
    for attempt in range(3):
        try:
            t = yf.Ticker(symbol)
            hist = t.history(period=period, interval="1d", auto_adjust=True)
            if hist is not None and len(hist) > 0:
                return hist
        except Exception as e:
            if attempt < 2:
                time.sleep(1 + attempt)
        time.sleep(0.3)
    return None


class DataPipeline:

    def fetch_price_snapshot(self, tickers: list) -> list:
        """Cached price snapshot for ticker bar"""
        key = "snapshot:" + ",".join(sorted(tickers))
        return _cached(key, lambda: self._do_price_snapshot(tickers))

    def _do_price_snapshot(self, tickers: list) -> list:
        results = []
        for t in tickers:
            yf_sym = TICKER_MAP.get(t, t)
            try:
                hist = _fetch_ticker_safe(yf_sym, period="5d")
                if hist is not None and len(hist) >= 2:
                    prev = float(hist["Close"].iloc[-2])
                    curr = float(hist["Close"].iloc[-1])
                    chg = ((curr - prev) / prev) * 100
                    results.append({
                        "symbol": t,
                        "price": round(curr, 4),
                        "change_pct": round(chg, 2),
                        "direction": "up" if chg >= 0 else "down"
                    })
                else:
                    results.append({"symbol": t, "price": None, "change_pct": None, "direction": "neutral"})
            except Exception as e:
                results.append({"symbol": t, "price": None, "change_pct": None, "direction": "neutral"})
        return results

    def fetch_price_history(self, symbols: list, period="90d") -> Dict[str, Any]:
        """Fetch OHLCV + technicals for each symbol"""
        result = {}
        for sym in symbols:
            yf_sym = TICKER_MAP.get(sym, sym)
            try:
                hist = _fetch_ticker_safe(yf_sym, period=period)
                if hist is None or len(hist) < 5:
                    result[sym] = {"symbol": sym, "error": "no_data"}
                    continue

                prices = [float(x) for x in hist["Close"].dropna().tolist()]
                volumes = [float(x) for x in hist["Volume"].dropna().tolist()]
                dates = [str(d.date()) for d in hist.index]

                ma20 = sum(prices[-20:]) / 20 if len(prices) >= 20 else None
                ma50 = sum(prices[-50:]) / 50 if len(prices) >= 50 else None
                vol = self._volatility(prices[-30:]) if len(prices) >= 5 else None
                rsi = self._rsi(prices) if len(prices) >= 15 else None
                trend = "bullish" if (ma20 and prices[-1] > ma20) else "bearish"
                strength = abs((prices[-1] - ma20) / ma20 * 100) if ma20 else 0

                result[sym] = {
                    "symbol": sym,
                    "current_price": round(prices[-1], 4),
                    "prices_30d": prices[-30:],
                    "volumes_30d": volumes[-30:],
                    "dates_30d": dates[-30:],
                    "ma20": round(ma20, 4) if ma20 else None,
                    "ma50": round(ma50, 4) if ma50 else None,
                    "volatility_30d": round(vol, 6) if vol else None,
                    "rsi_14": round(rsi, 1) if rsi else None,
                    "trend": trend,
                    "trend_strength_pct": round(strength, 2),
                    "high_90d": round(max(prices), 4),
                    "low_90d": round(min(prices), 4),
                }
            except Exception as e:
                result[sym] = {"symbol": sym, "error": str(e)}
        return result

    def fetch_macro_indicators(self) -> Dict[str, Any]:
        """Fetch macro indicators — cached"""
        return _cached("macro", self._do_macro)

    def _do_macro(self) -> Dict[str, Any]:
        macro = {}
        for name, sym in MACRO_TICKERS.items():
            try:
                hist = _fetch_ticker_safe(sym, period="5d")
                if hist is not None and len(hist) >= 2:
                    prev = float(hist["Close"].iloc[-2])
                    curr = float(hist["Close"].iloc[-1])
                    chg = ((curr - prev) / prev) * 100
                    macro[name] = {
                        "value": round(curr, 4),
                        "change_pct_1d": round(chg, 3),
                        "direction": "up" if chg >= 0 else "down"
                    }
                else:
                    macro[name] = {"value": None}
            except:
                macro[name] = {"value": None}
        return macro

    def fetch_fear_greed(self) -> Dict[str, Any]:
        """Fetch crypto Fear & Greed Index — cached"""
        return _cached("fear_greed", self._do_fear_greed, ttl=600)

    def _do_fear_greed(self) -> Dict[str, Any]:
        try:
            resp = requests.get(FEAR_GREED_URL, timeout=8)
            data = resp.json()
            entries = data.get("data", [])
            if entries:
                current = entries[0]
                week_avg = sum(int(e["value"]) for e in entries) / len(entries)
                return {
                    "current_value": int(current["value"]),
                    "current_label": current["value_classification"],
                    "week_average": round(week_avg, 1),
                    "trend": "increasing_fear" if int(entries[0]["value"]) < int(entries[-1]["value"]) else "decreasing_fear",
                    "history": [{"date": e["timestamp"], "value": int(e["value"]), "label": e["value_classification"]} for e in entries]
                }
        except Exception as e:
            pass
        return {"current_value": None, "current_label": "Unknown", "week_average": None, "trend": "unknown", "history": []}

    def fetch_news(self, max_per_feed=5) -> Dict[str, list]:
        """Fetch RSS news feeds — cached"""
        return _cached("news", lambda: self._do_news(max_per_feed), ttl=600)

    def _do_news(self, max_per_feed=5) -> Dict[str, list]:
        news = {}
        for feed_name, url in NEWS_FEEDS.items():
            try:
                feed = feedparser.parse(url)
                articles = []
                for entry in feed.entries[:max_per_feed]:
                    articles.append({
                        "title": entry.get("title", ""),
                        "summary": entry.get("summary", "")[:400],
                        "published": entry.get("published", ""),
                    })
                if articles:
                    news[feed_name] = articles
            except:
                pass
        return news

    def fetch_all(self, targets: list) -> Dict[str, Any]:
        """Master fetch — all layers"""
        print("[Pipeline] Fetching price history...")
        prices = self.fetch_price_history(targets, period="90d")
        print("[Pipeline] Fetching macro...")
        macro = self.fetch_macro_indicators()
        print("[Pipeline] Fetching Fear & Greed...")
        fear_greed = self.fetch_fear_greed()
        print("[Pipeline] Fetching news...")
        news = self.fetch_news()
        return {
            "fetched_at": datetime.utcnow().isoformat(),
            "targets": targets,
            "prices": prices,
            "macro": macro,
            "fear_greed": fear_greed,
            "news": news,
        }

    def compile_seed(self, world_data: dict, targets: list, horizons: list) -> str:
        """Compile world state into MiroFish seed document"""
        now = datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")

        def fp(v):  # format price
            if v is None: return "N/A"
            try: return f"{float(v):,.4f}"
            except: return str(v)

        def ff(v, d=2):  # format float
            if v is None: return "N/A"
            try: return f"{float(v):.{d}f}"
            except: return str(v)

        lines = [
            f"# FinFish World State Brief — {now}",
            f"## Prediction Targets: {', '.join(targets)}",
            f"## Horizons: {', '.join(horizons)}",
            "", "---", "", "## MACRO ENVIRONMENT", "",
        ]

        for key, val in world_data.get("macro", {}).items():
            if val.get("value") is not None:
                arrow = "↑" if val.get("direction") == "up" else "↓"
                chg = val.get("change_pct_1d")
                chg_s = f"{chg:+.2f}%" if chg is not None else "N/A"
                lines.append(f"- **{key}**: {val['value']} ({arrow} {chg_s} today)")

        fg = world_data.get("fear_greed", {})
        if fg.get("current_value") is not None:
            lines += ["", "## MARKET SENTIMENT", "",
                f"- **Fear & Greed**: {fg['current_value']}/100 — *{fg.get('current_label','?')}*",
                f"- **7-Day Average**: {fg.get('week_average','?')} — {fg.get('trend','?').replace('_',' ')}"]

        lines += ["", "## ASSET ANALYSIS", ""]
        for sym, data in world_data.get("prices", {}).items():
            if data.get("error"):
                lines.append(f"### {sym}\n- Data unavailable\n")
                continue
            rsi = data.get("rsi_14")
            rsi_note = ""
            if rsi is not None:
                if rsi > 70: rsi_note = " ⚠️ OVERBOUGHT"
                elif rsi < 30: rsi_note = " ⚠️ OVERSOLD"
            lines += [
                f"### {sym}",
                f"- **Price**: ${fp(data.get('current_price'))}",
                f"- **Trend**: {(data.get('trend') or 'unknown').upper()} ({ff(data.get('trend_strength_pct'))}% vs MA20)",
                f"- **RSI(14)**: {ff(rsi)}{rsi_note}",
                f"- **Volatility**: {ff(data.get('volatility_30d'), 4)}",
                f"- **90d Range**: ${fp(data.get('low_90d'))} – ${fp(data.get('high_90d'))}",
                "",
            ]

        lines += ["", "## NEWS & NARRATIVES", ""]
        for source, articles in world_data.get("news", {}).items():
            lines.append(f"### {source}")
            for a in articles[:3]:
                if a.get("title"):
                    lines.append(f"- {a['title']}")
            lines.append("")

        lines += [
            "---", "", "## SIMULATION INSTRUCTIONS", "",
            "Simulate a digital financial market with these agent types:",
            "- Retail traders (sentiment-driven, FOMO-reactive)",
            "- Institutional investors (fundamentals, slow-moving)",
            "- Crypto whales (on-chain watchers, large position holders)",
            "- Algorithmic bots (momentum, arbitrage)",
            "- News/media agents (narrative setters)",
            "- Short sellers (contrarian, fear amplifiers)",
            "",
            "For each target asset output:",
            "1. Directional bias (bullish/bearish/neutral)",
            "2. Confidence 0-100%",
            "3. Key simulation-derived drivers",
            "4. Risk factors",
            "5. Entry/exit timing per horizon",
        ]
        return "\n".join(lines)

    def _rsi(self, prices, period=14):
        if len(prices) < period + 1: return None
        deltas = [prices[i+1] - prices[i] for i in range(len(prices)-1)]
        gains = [max(d, 0) for d in deltas[-period:]]
        losses = [max(-d, 0) for d in deltas[-period:]]
        ag = sum(gains) / period
        al = sum(losses) / period
        if al == 0: return 100.0
        return 100 - (100 / (1 + ag / al))

    def _volatility(self, prices):
        if len(prices) < 2: return 0
        rets = [(prices[i] - prices[i-1]) / prices[i-1] for i in range(1, len(prices))]
        mean = sum(rets) / len(rets)
        return (sum((r - mean)**2 for r in rets) / len(rets)) ** 0.5
