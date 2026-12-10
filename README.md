A local-first live Nifty 50 pattern recognition scanner, interactive chart dashboard, and AI trading copilot built with FastAPI, 
React (Vite)**, Zerodha Kite Connect, and Gemini CLI (MCP).

## Architecture & Tech Stack

Backend (`backend/`):** Python 3.14, FastAPI, Uvicorn, WebSockets (`/ws`), Pandas, NumPy, SciPy, KiteConnect SDK (`kiteconnect`).
Frontend (`frontend/`):** React, Vite, TradingView Lightweight Charts (`lightweight-charts`).
AI & Order Bridge: `@google/gemini-cli` integrated with the Zerodha `kite` MCP server for natural-language account queries and order execution.

## Pattern Engine Methodology

backend/pattern_engine.py evaluates live and intraday OHLCV data using institutional price-action rules:
 Al Brooks (Trading Price Action*): Market cycle classification (`TIGHT_CHANNEL / BREAKOUT`, `BROAD_CHANNEL`, `TRADING_RANGE`), `H2` / `L2` second-entry pullbacks, and failed breakout traps.
 Thomas Bulkowski (*Encyclopedia of Chart Patterns*):** Double Tops/Bottoms and Head & Shoulders / Inverted Head & Shoulders with measured-move targets.
 Linda Raschke (*Street Smarts*):** Holy Grail 20-EMA trend pullbacks (`ADX > 28`) and Turtle Soup 20-bar liquidity sweeps.

## Project Structure

text
nifty-pattern-scanner/
├── backend/
│   ├── main.py              # FastAPI server, Kite OAuth callback, WebSocket stream, AI copilot
│   ├── pattern_engine.py    # Multi-timeframe institutional pattern detection engine
│   ├── requirements.txt     # Python dependencies
│   ├── .env                 # Local API keys (git-ignored)
│   └── access_token.txt     # Daily Zerodha session token (git-ignored)
├── frontend/
│   ├── src/                 # React dashboard and chart components
│   ├── package.json
│   └── vite.config.js
└── .gitignore
