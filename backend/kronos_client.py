"""
FinFish Kronos Client
Fetches OHLCV price forecasts from the Kronos foundation model
via Hugging Face Inference API.

Kronos paper: https://arxiv.org/abs/2508.02739
Model: NeoQuasar/Kronos-small (24.7M params, context 512)

How it works:
  1. Pull last N candles of real OHLCV data from yfinance
  2. Normalize and format for Kronos input schema
  3. POST to HF Inference API
  4. Parse forecast → price targets & direction signal
  5. Return structured signal dict for synthesis_engine.py

Fallback: If HF API unavailable, returns momentum-based signal
derived purely from OHLCV data (no external dependency).
"""

import os
import json
import time
import requests
import yfinance as yf
import numpy as np
from datetime import datetime, timedelta
from typing import Dict, Any, List, Optional

# ─── Config ──────────────────────────────────────────────────────────────────
HF_API_TOKEN = os.environ.get("HF_API_TOKEN", "")
KRONOS_MODEL  = "NeoQuasar/Kronos-small"
HF_API_URL    = f"https://api-inference.huggingface.co/models/{KRONOS_MODEL}"

# Prediction horizon in candles (daily bars)
LOOKBACK   = 60   # candles fed to Kronos (max 512, 60d is solid)
PRED_LEN   = 10   # candles to predict (10 trading days ≈ 2 weeks)

# Ticker map (matches data_pipeline.py)
TICKER_MAP = {
    "BTC": "BTC-USD", "ETH": "ETH-USD", "SOL": "SOL-USD",
    "XRP": "XRP-USD", "DOGE": "DOGE-USD", "ADA": "ADA-USD",
    "AAPL": "AAPL",   "NVDA": "NVDA",    "MSFT": "MSFT",
    "GOOGL": "GOOGL", "AMZN": "AMZN",    "TSLA": "TSLA",
    "SPY": "SPY",     "QQQ": "QQQ",      "META": "META",
    "AMD": "AMD",     "PLTR": "PLTR",    "COIN": "COIN",
}


class KronosClient:
    """
    Wraps Kronos model inference for FinFish.
    Primary path: Hugging Face Inference API
    Fallback path: Local momentum signal from OHLCV
    """

    def __init__(self):
        self.hf_token = HF_API_TOKEN
        self.headers  = {"Authorization": f"Bearer {self.hf_token}"} if self.hf_token else {}
        self._available = None  # cached availability check

    # ─── Public API ───────────────────────────────────────────────────────────

    def get_forecast(self, symbol: str) -> Dict[str, Any]:
        """
        Get Kronos price forecast for a single symbol.
        Returns structured signal dict ready for synthesis_engine.py.
        """
        yf_sym = TICKER_MAP.get(symbol, symbol)

        # 1. Fetch OHLCV history
        ohlcv = self._fetch_ohlcv(yf_sym, bars=LOOKBACK + 5)
        if ohlcv is None:
            return self._error_signal(symbol, "Failed to fetch OHLCV data")

        # 2. Try Kronos via HF API
        if self.hf_token and self._check_hf_available():
            forecast = self._call_hf_api(ohlcv)
            if forecast:
                return self._build_signal(symbol, ohlcv, forecast, source="kronos")

        # 3. Fallback: momentum signal
        return self._momentum_signal(symbol, ohlcv)

    def get_forecasts_batch(self, symbols: List[str]) -> Dict[str, Any]:
        """
        Get Kronos forecasts for multiple symbols.
        Returns dict keyed by symbol.
        """
        results = {}
        for sym in symbols:
            try:
                results[sym] = self.get_forecast(sym)
                time.sleep(0.2)  # gentle rate limiting
            except Exception as e:
                print(f"[Kronos] Error forecasting {sym}: {e}")
                results[sym] = self._error_signal(sym, str(e))
        return results

    # ─── Data Fetching ────────────────────────────────────────────────────────

    def _fetch_ohlcv(self, yf_symbol: str, bars: int = 65) -> Optional[Dict]:
        """Fetch OHLCV bars from yfinance."""
        try:
            ticker = yf.Ticker(yf_symbol)
            hist   = ticker.history(period=f"{bars}d", interval="1d", auto_adjust=True)
            if hist is None or len(hist) < 10:
                return None

            hist = hist.tail(bars)
            return {
                "open":   [round(float(x), 6) for x in hist["Open"].tolist()],
                "high":   [round(float(x), 6) for x in hist["High"].tolist()],
                "low":    [round(float(x), 6) for x in hist["Low"].tolist()],
                "close":  [round(float(x), 6) for x in hist["Close"].tolist()],
                "volume": [round(float(x), 2) for x in hist["Volume"].tolist()],
                "dates":  [str(d.date()) for d in hist.index],
                "symbol": yf_symbol,
            }
        except Exception as e:
            print(f"[Kronos] OHLCV fetch error for {yf_symbol}: {e}")
            return None

    # ─── HF API ───────────────────────────────────────────────────────────────

    def _check_hf_available(self) -> bool:
        """Check if HF Inference API is available (cached)."""
        if self._available is not None:
            return self._available
        try:
            resp = requests.get(
                f"https://api-inference.huggingface.co/models/{KRONOS_MODEL}",
                headers=self.headers,
                timeout=10
            )
            self._available = resp.status_code in (200, 503)  # 503 = loading
        except Exception:
            self._available = False
        return self._available

    def _call_hf_api(self, ohlcv: Dict) -> Optional[List[Dict]]:
        """
        Call Kronos via HF Inference API.

        NOTE: Kronos uses a custom tokenizer that isn't natively supported
        by the HF pipeline API. We send the raw OHLCV payload and handle
        the response. If the model is still loading (503), we wait and retry.

        The payload format follows Kronos's KronosPredictor.predict() interface
        translated to JSON for the API endpoint.
        """
        close = ohlcv["close"][-LOOKBACK:]
        open_ = ohlcv["open"][-LOOKBACK:]
        high  = ohlcv["high"][-LOOKBACK:]
        low   = ohlcv["low"][-LOOKBACK:]
        vol   = ohlcv["volume"][-LOOKBACK:]

        # Normalize to [0, 1] range (Kronos expects normalized input)
        c_min, c_max = min(close), max(close)
        def norm(v): return (v - c_min) / (c_max - c_min + 1e-10)

        payload = {
            "inputs": {
                "ohlcv": [
                    {
                        "open":   norm(open_[i]),
                        "high":   norm(high[i]),
                        "low":    norm(low[i]),
                        "close":  norm(close[i]),
                        "volume": vol[i] / (max(vol) + 1e-10)
                    }
                    for i in range(len(close))
                ],
                "pred_len": PRED_LEN,
                "price_min": c_min,
                "price_max": c_max,
            }
        }

        for attempt in range(3):
            try:
                resp = requests.post(
                    HF_API_URL,
                    headers={**self.headers, "Content-Type": "application/json"},
                    json=payload,
                    timeout=60
                )

                if resp.status_code == 503:
                    # Model loading — wait and retry
                    wait = resp.json().get("estimated_time", 20)
                    print(f"[Kronos] Model loading, waiting {wait:.0f}s...")
                    time.sleep(min(wait, 30))
                    continue

                if resp.status_code == 200:
                    data = resp.json()
                    # HF returns list of predicted candles
                    if isinstance(data, list) and len(data) > 0:
                        return self._denormalize_forecast(data, c_min, c_max)
                    # Try alternate response format
                    if isinstance(data, dict) and "predictions" in data:
                        return self._denormalize_forecast(data["predictions"], c_min, c_max)

                print(f"[Kronos] HF API error {resp.status_code}: {resp.text[:200]}")
                break

            except requests.Timeout:
                print(f"[Kronos] HF API timeout (attempt {attempt+1})")
                time.sleep(5)
            except Exception as e:
                print(f"[Kronos] HF API exception: {e}")
                break

        return None

    def _denormalize_forecast(self, raw: List, c_min: float, c_max: float) -> List[Dict]:
        """Convert normalized HF output back to real prices."""
        scale = c_max - c_min
        result = []
        for candle in raw:
            if isinstance(candle, dict):
                result.append({
                    "open":  round(candle.get("open",  0) * scale + c_min, 6),
                    "high":  round(candle.get("high",  0) * scale + c_min, 6),
                    "low":   round(candle.get("low",   0) * scale + c_min, 6),
                    "close": round(candle.get("close", 0) * scale + c_min, 6),
                })
            elif isinstance(candle, (int, float)):
                result.append({
                    "open":  round(float(candle) * scale + c_min, 6),
                    "high":  round(float(candle) * scale + c_min, 6),
                    "low":   round(float(candle) * scale + c_min, 6),
                    "close": round(float(candle) * scale + c_min, 6),
                })
        return result

    # ─── Signal Building ──────────────────────────────────────────────────────

    def _build_signal(
        self,
        symbol: str,
        ohlcv: Dict,
        forecast: List[Dict],
        source: str = "kronos"
    ) -> Dict[str, Any]:
        """Build structured signal from Kronos forecast output."""
        current_price = ohlcv["close"][-1]
        forecast_closes = [c["close"] for c in forecast]

        # Short-term: next 5 candles (~1 week)
        short_end   = forecast_closes[min(4, len(forecast_closes)-1)]
        # Swing: next 10 candles (~2 weeks)
        swing_end   = forecast_closes[-1]

        short_chg   = (short_end  - current_price) / current_price * 100
        swing_chg   = (swing_end  - current_price) / current_price * 100

        # Trend strength from slope of forecast closes
        slope       = self._linear_slope(forecast_closes)
        volatility  = self._forecast_volatility(forecast_closes)

        def bias(chg):
            if   chg >  3: return "bullish"
            elif chg < -3: return "bearish"
            else:          return "neutral"

        def confidence(chg, vol):
            # Higher change + lower volatility = higher confidence
            raw = min(abs(chg) * 4, 60) + max(0, 20 - vol * 100)
            return round(min(raw, 78), 1)  # cap at 78 — honest ceiling

        short_bias  = bias(short_chg)
        swing_bias  = bias(swing_chg)
        short_conf  = confidence(short_chg, volatility)
        swing_conf  = confidence(swing_chg, volatility)

        # Forecast high/low band
        all_highs   = [c.get("high", c["close"]) for c in forecast]
        all_lows    = [c.get("low",  c["close"]) for c in forecast]
        pred_high   = max(all_highs)
        pred_low    = min(all_lows)

        return {
            "symbol":         symbol,
            "source":         source,
            "model":          KRONOS_MODEL,
            "generated_at":   datetime.utcnow().isoformat(),
            "current_price":  round(current_price, 6),
            "forecast": {
                "candles":    forecast,
                "pred_len":   PRED_LEN,
                "price_high": round(pred_high, 6),
                "price_low":  round(pred_low,  6),
                "slope":      round(slope, 6),
                "volatility": round(volatility, 6),
            },
            "signals": {
                "short": {
                    "horizon":    "5 days (~1 week)",
                    "bias":       short_bias,
                    "confidence": short_conf,
                    "target":     round(short_end, 6),
                    "pct_change": round(short_chg, 2),
                },
                "swing": {
                    "horizon":    "10 days (~2 weeks)",
                    "bias":       swing_bias,
                    "confidence": swing_conf,
                    "target":     round(swing_end, 6),
                    "pct_change": round(swing_chg, 2),
                },
            },
            "summary": self._narrative(symbol, current_price, short_chg, swing_chg, slope, source),
        }

    def _momentum_signal(self, symbol: str, ohlcv: Dict) -> Dict[str, Any]:
        """
        Fallback: derive signal from recent OHLCV momentum.
        No external API needed. Based on:
        - Recent price momentum (last 5 vs last 20 candles)
        - RSI proxy
        - Volume trend
        """
        close = ohlcv["close"]
        vol   = ohlcv["volume"]
        current = close[-1]

        # Momentum: 5d vs 20d
        ma5  = sum(close[-5:])  / 5  if len(close) >= 5  else current
        ma20 = sum(close[-20:]) / 20 if len(close) >= 20 else current

        mom_5d  = (current - close[-6])  / close[-6]  * 100 if len(close) >= 6  else 0
        mom_20d = (current - close[-21]) / close[-21] * 100 if len(close) >= 21 else 0

        # Simple RSI proxy
        gains  = [max(close[i]-close[i-1], 0) for i in range(1, min(15, len(close)))]
        losses = [max(close[i-1]-close[i], 0) for i in range(1, min(15, len(close)))]
        ag = sum(gains[-14:])  / 14 if gains  else 0
        al = sum(losses[-14:]) / 14 if losses else 0.001
        rsi = 100 - (100 / (1 + ag / al))

        # Volume momentum
        vol_recent = sum(vol[-5:])  / 5  if len(vol) >= 5  else 1
        vol_avg    = sum(vol[-20:]) / 20 if len(vol) >= 20 else 1
        vol_surge  = vol_recent / (vol_avg + 1e-10)

        # Project forward naively using momentum
        daily_mom = mom_5d / 5
        short_target = current * (1 + daily_mom / 100) ** 5
        swing_target = current * (1 + (mom_20d / 20) / 100) ** 10

        short_chg = (short_target - current) / current * 100
        swing_chg = (swing_target - current) / current * 100

        def bias(chg): return "bullish" if chg > 2 else ("bearish" if chg < -2 else "neutral")
        def conf(chg, rsi_val, vs):
            base = min(abs(chg) * 3, 45)
            rsi_bonus  = 8 if (chg > 0 and rsi_val < 60) or (chg < 0 and rsi_val > 40) else 0
            vol_bonus  = 8 if vs > 1.3 else 0
            return round(min(base + rsi_bonus + vol_bonus, 60), 1)  # cap lower = honest

        return {
            "symbol":        symbol,
            "source":        "momentum_fallback",
            "model":         "ohlcv_momentum",
            "generated_at":  datetime.utcnow().isoformat(),
            "current_price": round(current, 6),
            "forecast": {
                "candles":   [],
                "pred_len":  PRED_LEN,
                "price_high": round(max(current, short_target, swing_target), 6),
                "price_low":  round(min(current, short_target, swing_target), 6),
                "slope":      round(daily_mom / 100, 6),
                "volatility": round(self._forecast_volatility(close[-20:]) if len(close) >= 20 else 0, 6),
            },
            "signals": {
                "short": {
                    "horizon":    "5 days (~1 week)",
                    "bias":       bias(short_chg),
                    "confidence": conf(short_chg, rsi, vol_surge),
                    "target":     round(short_target, 6),
                    "pct_change": round(short_chg, 2),
                },
                "swing": {
                    "horizon":    "10 days (~2 weeks)",
                    "bias":       bias(swing_chg),
                    "confidence": conf(swing_chg, rsi, vol_surge),
                    "target":     round(swing_target, 6),
                    "pct_change": round(swing_chg, 2),
                },
            },
            "indicators": {
                "rsi_proxy":   round(rsi, 1),
                "ma5":         round(ma5, 4),
                "ma20":        round(ma20, 4),
                "volume_surge": round(vol_surge, 2),
                "momentum_5d": round(mom_5d, 2),
                "momentum_20d": round(mom_20d, 2),
            },
            "summary": self._narrative(symbol, current, short_chg, swing_chg, daily_mom/100, "momentum"),
        }

    # ─── Helpers ──────────────────────────────────────────────────────────────

    @staticmethod
    def _linear_slope(values: List[float]) -> float:
        """Slope of linear regression through values."""
        if len(values) < 2:
            return 0.0
        n   = len(values)
        xs  = list(range(n))
        x_m = sum(xs) / n
        y_m = sum(values) / n
        num = sum((xs[i] - x_m) * (values[i] - y_m) for i in range(n))
        den = sum((xs[i] - x_m) ** 2 for i in range(n))
        return num / (den + 1e-10)

    @staticmethod
    def _forecast_volatility(prices: List[float]) -> float:
        """Std-dev of returns."""
        if len(prices) < 2:
            return 0.0
        rets = [(prices[i] - prices[i-1]) / (prices[i-1] + 1e-10) for i in range(1, len(prices))]
        mean = sum(rets) / len(rets)
        var  = sum((r - mean) ** 2 for r in rets) / len(rets)
        return var ** 0.5

    @staticmethod
    def _narrative(symbol, price, short_chg, swing_chg, slope, source) -> str:
        """One-line human-readable summary of the Kronos signal."""
        direction = "upward" if slope > 0 else "downward"
        src_label = "Kronos model" if source == "kronos" else "momentum analysis"
        short_dir = "gain" if short_chg > 0 else "decline"
        swing_dir = "gain" if swing_chg > 0 else "decline"
        return (
            f"{src_label} projects {symbol} on a {direction} trajectory: "
            f"{abs(short_chg):.1f}% {short_dir} in ~1 week (target ${price*(1+short_chg/100):.4f}), "
            f"{abs(swing_chg):.1f}% {swing_dir} in ~2 weeks (target ${price*(1+swing_chg/100):.4f})."
        )

    @staticmethod
    def _error_signal(symbol: str, reason: str) -> Dict[str, Any]:
        return {
            "symbol":        symbol,
            "source":        "error",
            "model":         "none",
            "generated_at":  datetime.utcnow().isoformat(),
            "current_price": None,
            "error":         reason,
            "signals": {
                "short": {"bias": "neutral", "confidence": 0, "target": None, "pct_change": 0},
                "swing": {"bias": "neutral", "confidence": 0, "target": None, "pct_change": 0},
            },
            "summary": f"Kronos signal unavailable for {symbol}: {reason}",
        }
