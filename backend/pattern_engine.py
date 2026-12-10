import numpy as np
from scipy.signal import argrelextrema

def analyze_market_structure(candles, order=4):
    """
    Scans candles for multiple geometric chart patterns and calculates Session Volume Profile (POC).
    Returns: (active_patterns_list, poc_price)
    """
    if len(candles) < order * 6:
        return [], None

    lows = np.array([c["low"] for c in candles])
    highs = np.array([c["high"] for c in candles])
    closes = np.array([c["close"] for c in candles])
    volumes = np.array([c.get("volume", 1) or 1 for c in candles])
    times = [c["time"] for c in candles]
    current_close = float(closes[-1])

    # 1. Session Volume Profile / TPO-Weighted Point of Control (POC)
    price_min, price_max = float(np.min(lows)), float(np.max(highs))
    poc_price = None
    if price_max > price_min:
        bins = np.arange(price_min, price_max + 5, 5.0)
        if len(bins) > 1:
            hist, edges = np.histogram(closes, bins=bins, weights=volumes)
            max_bin_idx = int(np.argmax(hist))
            poc_price = round(float((edges[max_bin_idx] + edges[max_bin_idx + 1]) / 2), 2)

    low_idx = argrelextrema(lows, np.less_equal, order=order)[0]
    high_idx = argrelextrema(highs, np.greater_equal, order=order)[0]
    patterns = []

    # 2. Inverted Head & Shoulders (Bullish)
    if len(low_idx) >= 3 and len(high_idx) >= 2:
        ls_i, h_i, rs_i = low_idx[-3], low_idx[-2], low_idx[-1]
        ls_v, h_v, rs_v = lows[ls_i], lows[h_i], lows[rs_i]
        if h_v < ls_v and h_v < rs_v and abs(ls_v - rs_v) / h_v <= 0.004:
            p1_c = [i for i in high_idx if ls_i < i < h_i]
            p2_c = [i for i in high_idx if h_i < i < rs_i]
            if p1_c and p2_c:
                p1 = max(p1_c, key=lambda i: highs[i])
                p2 = max(p2_c, key=lambda i: highs[i])
                neck = round(float((highs[p1] + highs[p2]) / 2), 2)
                patterns.append({
                    "name": "Inverted Head & Shoulders",
                    "bias": "BULLISH",
                    "points": [
                        {"time": times[ls_i], "value": float(ls_v)},
                        {"time": times[p1], "value": float(highs[p1])},
                        {"time": times[h_i], "value": float(h_v)},
                        {"time": times[p2], "value": float(highs[p2])},
                        {"time": times[rs_i], "value": float(rs_v)},
                    ],
                    "neckline": [
                        {"time": times[p1], "value": float(highs[p1])},
                        {"time": times[-1], "value": float(highs[p2])},
                    ],
                    "level": neck,
                    "breakout": bool(current_close > highs[p2]),
                })

    # 3. Standard Head & Shoulders (Bearish)
    if len(high_idx) >= 3 and len(low_idx) >= 2:
        ls_i, h_i, rs_i = high_idx[-3], high_idx[-2], high_idx[-1]
        ls_v, h_v, rs_v = highs[ls_i], highs[h_i], highs[rs_i]
        if h_v > ls_v and h_v > rs_v and abs(ls_v - rs_v) / h_v <= 0.004:
            v1_c = [i for i in low_idx if ls_i < i < h_i]
            v2_c = [i for i in low_idx if h_i < i < rs_i]
            if v1_c and v2_c:
                v1 = min(v1_c, key=lambda i: lows[i])
                v2 = min(v2_c, key=lambda i: lows[i])
                neck = round(float((lows[v1] + lows[v2]) / 2), 2)
                patterns.append({
                    "name": "Head & Shoulders",
                    "bias": "BEARISH",
                    "points": [
                        {"time": times[ls_i], "value": float(ls_v)},
                        {"time": times[v1], "value": float(lows[v1])},
                        {"time": times[h_i], "value": float(h_v)},
                        {"time": times[v2], "value": float(lows[v2])},
                        {"time": times[rs_i], "value": float(rs_v)},
                    ],
                    "neckline": [
                        {"time": times[v1], "value": float(lows[v1])},
                        {"time": times[-1], "value": float(lows[v2])},
                    ],
                    "level": neck,
                    "breakout": bool(current_close < lows[v2]),
                })

    # 4. Double Bottom (Bullish)
    if len(low_idx) >= 2 and len(high_idx) >= 1:
        b1_i, b2_i = low_idx[-2], low_idx[-1]
        b1_v, b2_v = lows[b1_i], lows[b2_i]
        if abs(b1_v - b2_v) / b1_v <= 0.0025 and (b2_i - b1_i) >= order * 2:
            mid_highs = [i for i in high_idx if b1_i < i < b2_i]
            if mid_highs:
                pk = max(mid_highs, key=lambda i: highs[i])
                neck = round(float(highs[pk]), 2)
                patterns.append({
                    "name": "Double Bottom",
                    "bias": "BULLISH",
                    "points": [
                        {"time": times[b1_i], "value": float(b1_v)},
                        {"time": times[pk], "value": float(highs[pk])},
                        {"time": times[b2_i], "value": float(b2_v)},
                    ],
                    "neckline": [
                        {"time": times[pk], "value": float(highs[pk])},
                        {"time": times[-1], "value": float(highs[pk])},
                    ],
                    "level": neck,
                    "breakout": bool(current_close > neck),
                })

    # 5. Double Top (Bearish)
    if len(high_idx) >= 2 and len(low_idx) >= 1:
        t1_i, t2_i = high_idx[-2], high_idx[-1]
        t1_v, t2_v = highs[t1_i], highs[t2_i]
        if abs(t1_v - t2_v) / t1_v <= 0.0025 and (t2_i - t1_i) >= order * 2:
            mid_lows = [i for i in low_idx if t1_i < i < t2_i]
            if mid_lows:
                tr = min(mid_lows, key=lambda i: lows[i])
                neck = round(float(lows[tr]), 2)
                patterns.append({
                    "name": "Double Top",
                    "bias": "BEARISH",
                    "points": [
                        {"time": times[t1_i], "value": float(t1_v)},
                        {"time": times[tr], "value": float(lows[tr])},
                        {"time": times[t2_i], "value": float(t2_v)},
                    ],
                    "neckline": [
                        {"time": times[tr], "value": float(lows[tr])},
                        {"time": times[-1], "value": float(lows[tr])},
                    ],
                    "level": neck,
                    "breakout": bool(current_close < neck),
                })

    # 6. Ascending / Descending Triangle (Compression)
    if len(high_idx) >= 2 and len(low_idx) >= 2:
        h1_i, h2_i = high_idx[-2], high_idx[-1]
        l1_i, l2_i = low_idx[-2], low_idx[-1]
        h1_v, h2_v = highs[h1_i], highs[h2_i]
        l1_v, l2_v = lows[l1_i], lows[l2_i]

        # Flat top + higher lows = Ascending Triangle
        if abs(h1_v - h2_v) / h1_v <= 0.002 and l2_v > l1_v * 1.001:
            res = round(float((h1_v + h2_v) / 2), 2)
            patterns.append({
                "name": "Ascending Triangle",
                "bias": "BULLISH",
                "points": [
                    {"time": times[l1_i], "value": float(l1_v)},
                    {"time": times[h1_i], "value": float(h1_v)},
                    {"time": times[l2_i], "value": float(l2_v)},
                    {"time": times[h2_i], "value": float(h2_v)},
                ],
                "neckline": [
                    {"time": times[h1_i], "value": res},
                    {"time": times[-1], "value": res},
                ],
                "level": res,
                "breakout": bool(current_close > res),
            })
        # Flat bottom + lower highs = Descending Triangle
        elif abs(l1_v - l2_v) / l1_v <= 0.002 and h2_v < h1_v * 0.999:
            sup = round(float((l1_v + l2_v) / 2), 2)
            patterns.append({
                "name": "Descending Triangle",
                "bias": "BEARISH",
                "points": [
                    {"time": times[h1_i], "value": float(h1_v)},
                    {"time": times[l1_i], "value": float(l1_v)},
                    {"time": times[h2_i], "value": float(h2_v)},
                    {"time": times[l2_i], "value": float(l2_v)},
                ],
                "neckline": [
                    {"time": times[l1_i], "value": sup},
                    {"time": times[-1], "value": sup},
                ],
                "level": sup,
                "breakout": bool(current_close < sup),
            })

    return patterns, poc_price

def calculate_expected_move(spot_price, atm_ce_ltp, atm_pe_ltp):
    if not spot_price or not atm_ce_ltp or not atm_pe_ltp:
        return None
    straddle = atm_ce_ltp + atm_pe_ltp
    return {
        "straddle": round(straddle, 2),
        "upper_band": round(spot_price + straddle, 2),
        "lower_band": round(spot_price - straddle, 2),
    }
