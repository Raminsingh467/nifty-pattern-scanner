import os
import json
import asyncio
import datetime
import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from kiteconnect import KiteConnect, KiteTicker
from dotenv import load_dotenv
from pattern_engine import analyze_market_structure, calculate_expected_move

load_dotenv()

API_KEY = os.getenv("KITE_API_KEY")
API_SECRET = os.getenv("KITE_API_SECRET")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
TOKEN_FILE = "access_token.txt"
NIFTY_TOKEN = 256265

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

kite = KiteConnect(api_key=API_KEY)
connected_clients = set()
candles = []
spread_candles = []

agg_config = {"mode": "time", "value": 60, "tick_counter": 0}
live_quotes = {
    "spot": 0.0,
    "fut": 0.0,
    "ce_ltp": 0.0,
    "pe_ltp": 0.0,
    "atm_strike": 0,
    "ce_symbol": "",
    "pe_symbol": "",
}
tokens_map = {"fut": None, "ce": None, "pe": None}
kws = None

class CopilotQuery(BaseModel):
    prompt: str

class OrderRequest(BaseModel):
    tradingsymbol: str
    transaction_type: str   # "BUY" or "SELL"
    quantity: int = 65      # 1 Nifty 50 lot = 65 qty
    order_type: str = "MARKET"
    price: float = 0.0

def save_token(token):
    with open(TOKEN_FILE, "w") as f:
        f.write(token)

def load_token():
    if os.path.exists(TOKEN_FILE):
        with open(TOKEN_FILE, "r") as f:
            return f.read().strip()
    return None

def fetch_initial_history():
    global candles
    to_date = datetime.datetime.now()
    from_date = to_date - datetime.timedelta(days=3)
    try:
        hist = kite.historical_data(NIFTY_TOKEN, from_date, to_date, "minute")
        candles = [
            {
                "time": int(row["date"].timestamp()),
                "open": row["open"],
                "high": row["high"],
                "low": row["low"],
                "close": row["close"],
                "volume": row.get("volume", 100) or 100,
            }
            for row in hist[-250:]
        ]
    except Exception as e:
        print("History fetch error:", e)

def lookup_derivatives(spot):
    try:
        instruments = kite.instruments("NFO")
        nifty_futs = sorted(
            [i for i in instruments if i["name"] == "NIFTY" and i["instrument_type"] == "FUT"],
            key=lambda x: x["expiry"],
        )
        fut_tok = nifty_futs[0]["instrument_token"] if nifty_futs else None

        nifty_opts = [
            i for i in instruments
            if i["name"] == "NIFTY" and i["instrument_type"] in ("CE", "PE")
        ]
        expiries = sorted(list(set(i["expiry"] for i in nifty_opts)))
        nearest_expiry = expiries[0]
        atm_strike = round(spot / 50) * 50

        ce_obj = next((i for i in nifty_opts if i["expiry"] == nearest_expiry and i["strike"] == atm_strike and i["instrument_type"] == "CE"), None)
        pe_obj = next((i for i in nifty_opts if i["expiry"] == nearest_expiry and i["strike"] == atm_strike and i["instrument_type"] == "PE"), None)

        return (
            fut_tok,
            ce_obj["instrument_token"] if ce_obj else None,
            pe_obj["instrument_token"] if pe_obj else None,
            atm_strike,
            ce_obj["tradingsymbol"] if ce_obj else f"NIFTY{atm_strike}CE",
            pe_obj["tradingsymbol"] if pe_obj else f"NIFTY{atm_strike}PE",
        )
    except Exception as e:
        print("Derivative lookup error:", e)
        return None, None, None, 0, "", ""

def start_ticker(access_token):
    global kws
    kite.set_access_token(access_token)
    fetch_initial_history()

    base_spot = candles[-1]["close"] if candles else 25800.0
    fut_tok, ce_tok, pe_tok, strike, ce_sym, pe_sym = lookup_derivatives(base_spot)
    tokens_map["fut"] = fut_tok
    tokens_map["ce"] = ce_tok
    tokens_map["pe"] = pe_tok
    live_quotes["atm_strike"] = strike
    live_quotes["ce_symbol"] = ce_sym
    live_quotes["pe_symbol"] = pe_sym

    kws = KiteTicker(API_KEY, access_token)

    def on_ticks(ws, ticks):
        global candles, spread_candles
        for t in ticks:
            tok = t["instrument_token"]
            ltp = t["last_price"]

            if tok == NIFTY_TOKEN:
                live_quotes["spot"] = ltp
                now = int(datetime.datetime.now().timestamp())

                if agg_config["mode"] == "time":
                    bucket = now - (now % agg_config["value"])
                    new_bar = not candles or candles[-1]["time"] != bucket
                else:
                    agg_config["tick_counter"] += 1
                    bucket = now if (not candles or agg_config["tick_counter"] >= agg_config["value"]) else candles[-1]["time"]
                    new_bar = not candles or agg_config["tick_counter"] >= agg_config["value"]
                    if new_bar:
                        agg_config["tick_counter"] = 0

                if new_bar:
                    candles.append({"time": bucket, "open": ltp, "high": ltp, "low": ltp, "close": ltp, "volume": 1})
                    if len(candles) > 500:
                        candles.pop(0)
                else:
                    c = candles[-1]
                    c["high"] = max(c["high"], ltp)
                    c["low"] = min(c["low"], ltp)
                    c["close"] = ltp
                    c["volume"] += 1

                if live_quotes["fut"] > 0:
                    spread_val = round(live_quotes["fut"] - ltp, 2)
                    if not spread_candles or spread_candles[-1]["time"] != candles[-1]["time"]:
                        spread_candles.append({"time": candles[-1]["time"], "value": spread_val})
                        if len(spread_candles) > 500:
                            spread_candles.pop(0)
                    else:
                        spread_candles[-1]["value"] = spread_val

            elif tok == tokens_map["fut"]:
                live_quotes["fut"] = ltp
            elif tok == tokens_map["ce"]:
                live_quotes["ce_ltp"] = ltp
            elif tok == tokens_map["pe"]:
                live_quotes["pe_ltp"] = ltp

        patterns, poc = analyze_market_structure(candles)
        exp_move = calculate_expected_move(live_quotes["spot"], live_quotes["ce_ltp"], live_quotes["pe_ltp"])

        payload = json.dumps({
            "type": "tick",
            "candle": candles[-1] if candles else None,
            "spread_point": spread_candles[-1] if spread_candles else None,
            "patterns": patterns,
            "poc": poc,
            "expected_move": exp_move,
            "quotes": live_quotes,
        })

        for client in list(connected_clients):
            try:
                asyncio.run(client.send_text(payload))
            except Exception:
                pass

    def on_connect(ws, response):
        sub_tokens = [NIFTY_TOKEN]
        for k in ("fut", "ce", "pe"):
            if tokens_map[k]:
                sub_tokens.append(tokens_map[k])
        ws.subscribe(sub_tokens)
        ws.set_mode(ws.MODE_FULL, sub_tokens)

    kws.on_ticks = on_ticks
    kws.on_connect = on_connect
    kws.connect(threaded=True)

@app.get("/login")
def login():
    return RedirectResponse(kite.login_url())

@app.get("/callback")
def callback(request_token: str):
    data = kite.generate_session(request_token, api_secret=API_SECRET)
    access_token = data["access_token"]
    save_token(access_token)
    start_ticker(access_token)
    return {"status": "Authenticated and Ticker Started. You can return to the React app."}

@app.post("/aggregation/{mode}/{value}")
def set_aggregation(mode: str, value: int):
    agg_config["mode"] = mode
    agg_config["value"] = value
    agg_config["tick_counter"] = 0
    return agg_config

@app.post("/place-order")
def place_kite_order(order: OrderRequest):
    try:
        order_id = kite.place_order(
            variety=kite.VARIETY_REGULAR,
            exchange=kite.EXCHANGE_NFO,
            tradingsymbol=order.tradingsymbol,
            transaction_type=order.transaction_type,
            quantity=order.quantity,
            product=kite.PRODUCT_MIS,
            order_type=order.order_type,
            price=order.price if order.order_type == "LIMIT" else None,
        )
        return {"status": "Order Placed", "order_id": str(order_id)}
    except Exception as e:
        return {"status": "Error", "detail": str(e)}

@app.post("/copilot")
async def ai_copilot(query: CopilotQuery):
    patterns, poc = analyze_market_structure(candles)
    exp_move = calculate_expected_move(live_quotes["spot"], live_quotes["ce_ltp"], live_quotes["pe_ltp"])
    spot = live_quotes["spot"] or (candles[-1]["close"] if candles else 0)
    basis = round(live_quotes["fut"] - spot, 2) if live_quotes["fut"] else "N/A"

    # Build a suggested trade ticket based on top detected pattern bias
    top_pat = patterns[0] if patterns else None
    is_bearish = top_pat and top_pat["bias"] == "BEARISH"
    suggested_symbol = (live_quotes["pe_symbol"] if is_bearish else live_quotes["ce_symbol"]) or "NIFTY25800CE"
    suggested_ticket = {
        "tradingsymbol": suggested_symbol,
        "transaction_type": "BUY",
        "quantity": 65,
        "bias": "BEARISH (PE)" if is_bearish else "BULLISH (CE)",
    }

    context_summary = (
        f"Nifty 50 Spot: {spot}, Futures Basis: {basis}, Session POC: {poc}, "
        f"ATM CE Symbol: {live_quotes['ce_symbol']} (LTP {live_quotes['ce_ltp']}), "
        f"ATM PE Symbol: {live_quotes['pe_symbol']} (LTP {live_quotes['pe_ltp']}), "
        f"Expected Move: {exp_move}, Active Patterns: {[p['name'] + ' (' + p['bias'] + ', level ' + str(p['level']) + ')' for p in patterns]}"
    )

    # 1. Try Gemini API if configured in .env
    if GEMINI_API_KEY and GEMINI_API_KEY != "your_gemini_api_key_here":
        try:
            from google import genai
            client = genai.Client(api_key=GEMINI_API_KEY)
            prompt = (
                f"You are an intraday Nifty 50 options trading assistant. Live market data: {context_summary}. "
                f"User query: {query.prompt}. Provide a crisp 3-sentence tactical setup (bias, key breakout/invalidation level, and risk note)."
            )
            resp = client.models.generate_content(model="gemini-2.5-flash", contents=prompt)
            return {"reply": resp.text, "source": "Gemini 2.5 Flash", "ticket": suggested_ticket}
        except Exception as e:
            print("Gemini API fallback:", e)

    # 2. Try local Ollama LLM
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.post(
                "http://127.0.0.1:11434/api/generate",
                json={
                    "model": "llama3.2",
                    "prompt": f"You are an intraday Nifty 50 options analyst. Data: {context_summary}. User asks: {query.prompt}. Reply in 3 concise sentences.",
                    "stream": False,
                },
            )
            if resp.status_code == 200:
                return {"reply": resp.json().get("response", ""), "source": "Local Ollama LLM", "ticket": suggested_ticket}
    except Exception:
        pass

    # 3. Quantitative Desk Engine Fallback
    pat_text = ", ".join([f"{p['name']} ({p['bias']} @ {p['level']})" for p in patterns]) if patterns else "No confirmed geometric pattern yet"
    em_text = f"{exp_move['lower_band']} – {exp_move['upper_band']} (±{exp_move['straddle']} pts)" if exp_move else "Awaiting live ATM option ticks"
    reply = (
        f"📊 Desk Snapshot @ {spot or 'Market Closed'}:\n"
        f"• Structure: {pat_text}.\n"
        f"• Key Levels: Session POC at {poc or 'N/A'} | Expected Move: {em_text}.\n"
        f"• Ready Ticket: {suggested_symbol} (1 Lot = 65 Qty) prepared below for confirmation."
    )
    return {"reply": reply, "source": "Desk Telemetry Engine", "ticket": suggested_ticket}

@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await ws.accept()
    connected_clients.add(ws)
    patterns, poc = analyze_market_structure(candles)
    await ws.send_text(json.dumps({
        "type": "init",
        "candles": candles,
        "spread": spread_candles,
        "patterns": patterns,
        "poc": poc,
        "quotes": live_quotes,
    }))
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        connected_clients.remove(ws)

@app.on_event("startup")
def startup_event():
    token = load_token()
    if token:
        try:
            kite.set_access_token(token)
            kite.profile()
            start_ticker(token)
        except Exception:
            print("Saved token expired. Visit http://127.0.0.1:8000/login to authenticate.")
