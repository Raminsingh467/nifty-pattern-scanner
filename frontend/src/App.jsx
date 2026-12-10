import React, { useEffect, useRef, useState } from "react";
import { createChart, CandlestickSeries, LineSeries } from "lightweight-charts";
import { Activity, Bell, Bot, CheckCircle2, Download, Layers, LogIn, Send, ShieldAlert, TrendingUp, Volume2 } from "lucide-react";

export default function App() {
  const chartContainerRef = useRef(null);
  const candleSeriesRef = useRef(null);
  const spreadSeriesRef = useRef(null);
  const patternSeriesRef = useRef(null);
  const necklineSeriesRef = useRef(null);
  const priceLinesRef = useRef([]);
  const candlesDataRef = useRef([]);
  const lastAlertedRef = useRef("");

  const [spot, setSpot] = useState(0);
  const [fut, setFut] = useState(0);
  const [aggLabel, setAggLabel] = useState("1m");
  const [chartMode, setChartMode] = useState("candles");
  const [patterns, setPatterns] = useState([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [poc, setPoc] = useState(null);
  const [expectedMove, setExpectedMove] = useState(null);
  const [status, setStatus] = useState("Disconnected");
  const [soundEnabled, setSoundEnabled] = useState(true);

  // AI Copilot & One-Click Order Ticket State
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState([
    { role: "bot", text: "AI Copilot & Kite Order Bridge active. Ask for a setup analysis or review the quick order ticket below." },
  ]);
  const [loadingAi, setLoadingAi] = useState(false);
  const [ticket, setTicket] = useState({
    tradingsymbol: "NIFTY25800CE",
    transaction_type: "BUY",
    lots: 1,
  });
  const [orderFeedback, setOrderFeedback] = useState(null);

  const playBreakoutChime = () => {
    if (!soundEnabled) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.25);
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch (e) {}
  };

  const updateHorizontalLevels = (pocVal, emVal) => {
    const series = candleSeriesRef.current;
    if (!series) return;
    priceLinesRef.current.forEach((line) => series.removePriceLine(line));
    priceLinesRef.current = [];

    if (pocVal) {
      priceLinesRef.current.push(
        series.createPriceLine({
          price: pocVal,
          color: "#a855f7",
          lineWidth: 2,
          lineStyle: 2,
          axisLabelVisible: true,
          title: "Volume POC",
        })
      );
    }
    if (emVal) {
      priceLinesRef.current.push(
        series.createPriceLine({
          price: emVal.upper_band,
          color: "#22c55e",
          lineWidth: 1,
          lineStyle: 1,
          axisLabelVisible: true,
          title: "EM Upper",
        }),
        series.createPriceLine({
          price: emVal.lower_band,
          color: "#ef4444",
          lineWidth: 1,
          lineStyle: 1,
          axisLabelVisible: true,
          title: "EM Lower",
        })
      );
    }
  };

  useEffect(() => {
    const chart = createChart(chartContainerRef.current, {
      layout: { background: { color: "#0b0e14" }, textColor: "#d1d4dc" },
      grid: { vertLines: { color: "#1c202a" }, horzLines: { color: "#1c202a" } },
      width: chartContainerRef.current.clientWidth,
      height: 500,
      timeScale: { timeVisible: true, secondsVisible: true },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#26a69a",
      downColor: "#ef5350",
      borderVisible: false,
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
    });

    const spreadSeries = chart.addSeries(LineSeries, {
      color: "#38bdf8",
      lineWidth: 2,
      visible: false,
      title: "Fut - Spot Spread",
    });

    const patternSeries = chart.addSeries(LineSeries, {
      color: "#f59e0b",
      lineWidth: 2,
      title: "Pattern",
    });

    const necklineSeries = chart.addSeries(LineSeries, {
      color: "#3b82f6",
      lineWidth: 2,
      lineStyle: 2,
      title: "Neckline",
    });

    candleSeriesRef.current = candleSeries;
    spreadSeriesRef.current = spreadSeries;
    patternSeriesRef.current = patternSeries;
    necklineSeriesRef.current = necklineSeries;

    const handleResize = () => {
      if (chartContainerRef.current) {
        chart.applyOptions({ width: chartContainerRef.current.clientWidth });
      }
    };
    window.addEventListener("resize", handleResize);

    const ws = new WebSocket("ws://127.0.0.1:8000/ws");
    ws.onopen = () => setStatus("Live Connected");
    ws.onclose = () => setStatus("Disconnected");

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);

      if (msg.type === "init") {
        if (msg.candles?.length) {
          candlesDataRef.current = msg.candles;
          candleSeries.setData(msg.candles);
          setSpot(msg.candles[msg.candles.length - 1].close);
        }
        if (msg.spread?.length) spreadSeries.setData(msg.spread);
        if (msg.quotes?.ce_symbol) {
          setTicket((prev) => ({ ...prev, tradingsymbol: msg.quotes.ce_symbol }));
        }
      }

      if (msg.type === "tick" && msg.candle) {
        candleSeries.update(msg.candle);
        if (msg.quotes?.spot) setSpot(msg.quotes.spot);
        if (msg.quotes?.fut) setFut(msg.quotes.fut);

        const list = candlesDataRef.current;
        if (list.length && list[list.length - 1].time === msg.candle.time) {
          list[list.length - 1] = msg.candle;
        } else {
          list.push(msg.candle);
        }

        if (msg.spread_point) {
          spreadSeries.update(msg.spread_point);
        }
      }

      if (msg.patterns) {
        setPatterns(msg.patterns);
        const active = msg.patterns[0];
        if (active) {
          patternSeries.setData(active.points);
          necklineSeries.setData(active.neckline);
          if (active.breakout && lastAlertedRef.current !== `${active.name}_${active.level}`) {
            lastAlertedRef.current = `${active.name}_${active.level}`;
            playBreakoutChime();
          }
        }
      }

      if (msg.poc !== undefined || msg.expected_move !== undefined) {
        if (msg.poc !== undefined) setPoc(msg.poc);
        if (msg.expected_move !== undefined) setExpectedMove(msg.expected_move);
        updateHorizontalLevels(msg.poc, msg.expected_move);
      }
    };

    return () => {
      window.removeEventListener("resize", handleResize);
      ws.close();
      chart.remove();
    };
  }, []);

  const selectPatternOverlay = (idx) => {
    setSelectedIdx(idx);
    const p = patterns[idx];
    if (p && patternSeriesRef.current && necklineSeriesRef.current) {
      patternSeriesRef.current.setData(p.points);
      necklineSeriesRef.current.setData(p.neckline);
    }
  };

  const toggleChartMode = (mode) => {
    setChartMode(mode);
    const isSpread = mode === "spread";
    candleSeriesRef.current?.applyOptions({ visible: !isSpread });
    patternSeriesRef.current?.applyOptions({ visible: !isSpread });
    necklineSeriesRef.current?.applyOptions({ visible: !isSpread });
    spreadSeriesRef.current?.applyOptions({ visible: isSpread });
  };

  const changeAggregation = async (label, mode, value) => {
    setAggLabel(label);
    await fetch(`http://127.0.0.1:8000/aggregation/${mode}/${value}`, { method: "POST" });
  };

  const exportCSV = () => {
    const rows = [
      ["Timestamp", "Open", "High", "Low", "Close", "Volume"],
      ...candlesDataRef.current.map((c) => [c.time, c.open, c.high, c.low, c.close, c.volume || 0]),
    ];
    const csvContent = "data:text/csv;charset=utf-8," + rows.map((e) => e.join(",")).join("\n");
    const link = document.createElement("a");
    link.setAttribute("href", encodeURI(csvContent));
    link.setAttribute("download", `nifty_${aggLabel}_data.csv`);
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const sendCopilotQuery = async (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const userMsg = chatInput;
    setMessages((prev) => [...prev, { role: "user", text: userMsg }]);
    setChatInput("");
    setLoadingAi(true);

    try {
      const res = await fetch("http://127.0.0.1:8000/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: userMsg }),
      });
      const data = await res.json();
      setMessages((prev) => [...prev, { role: "bot", text: `${data.reply}\n— [${data.source}]` }]);
      if (data.ticket) {
        setTicket((prev) => ({
          ...prev,
          tradingsymbol: data.ticket.tradingsymbol,
          transaction_type: data.ticket.transaction_type,
        }));
      }
    } catch (err) {
      setMessages((prev) => [...prev, { role: "bot", text: "Backend unreachable on port 8000." }]);
    } finally {
      setLoadingAi(false);
    }
  };

  const executeOrder = async () => {
    setOrderFeedback({ status: "Sending..." });
    try {
      const res = await fetch("http://127.0.0.1:8000/place-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tradingsymbol: ticket.tradingsymbol.toUpperCase(),
          transaction_type: ticket.transaction_type,
          quantity: Number(ticket.lots) * 65,
          order_type: "MARKET",
        }),
      });
      const data = await res.json();
      setOrderFeedback(data);
    } catch (err) {
      setOrderFeedback({ status: "Error", detail: "Failed to reach backend" });
    }
  };

  return (
    <div style={{ backgroundColor: "#0b0e14", color: "#e2e8f0", minHeight: "100vh", padding: "14px", fontFamily: "system-ui, sans-serif" }}>
      {/* Header Bar */}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "12px", borderBottom: "1px solid #1e293b", paddingBottom: "10px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <h2 style={{ margin: 0, display: "flex", alignItems: "center", gap: "8px", fontSize: "1.15rem" }}>
            <Activity color="#26a69a" /> NIFTY 50 AI Terminal
          </h2>
          <span style={{ fontSize: "1.2rem", fontWeight: "bold", color: "#38bdf8" }}>
            {spot ? spot.toFixed(2) : "---"}
          </span>
          {fut > 0 && (
            <span style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
              Basis: <strong style={{ color: fut - spot >= 0 ? "#4ade80" : "#f87171" }}>{(fut - spot).toFixed(1)}</strong>
            </span>
          )}
          <span style={{ fontSize: "0.75rem", padding: "3px 8px", borderRadius: "4px", backgroundColor: status === "Live Connected" ? "#064e3b" : "#7f1d1d" }}>
            {status}
          </span>
        </div>

        {/* Controls */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
          {[
            { label: "15s", mode: "time", val: 15 },
            { label: "1m", mode: "time", val: 60 },
            { label: "5m", mode: "time", val: 300 },
            { label: "15m", mode: "time", val: 900 },
            { label: "50T", mode: "tick", val: 50 },
            { label: "100T", mode: "tick", val: 100 },
          ].map((tf) => (
            <button
              key={tf.label}
              onClick={() => changeAggregation(tf.label, tf.mode, tf.val)}
              style={{
                padding: "5px 10px",
                backgroundColor: aggLabel === tf.label ? "#2563eb" : "#1e293b",
                color: "#fff",
                border: "none",
                borderRadius: "4px",
                cursor: "pointer",
                fontSize: "0.8rem",
              }}
            >
              {tf.label}
            </button>
          ))}

          <button
            onClick={() => toggleChartMode(chartMode === "candles" ? "spread" : "candles")}
            style={{ display: "flex", alignItems: "center", gap: "4px", padding: "5px 10px", backgroundColor: chartMode === "spread" ? "#0284c7" : "#1e293b", color: "#fff", border: "1px solid #334155", borderRadius: "4px", cursor: "pointer", fontSize: "0.8rem" }}
          >
            <Layers size={14} /> {chartMode === "candles" ? "Spread" : "Candles"}
          </button>

          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            title="Toggle Audio Alerts"
            style={{ padding: "5px 8px", backgroundColor: soundEnabled ? "#1e293b" : "#450a0a", color: "#cbd5e1", border: "1px solid #334155", borderRadius: "4px", cursor: "pointer" }}
          >
            <Volume2 size={15} />
          </button>

          <button
            onClick={exportCSV}
            style={{ display: "flex", alignItems: "center", gap: "4px", padding: "5px 10px", backgroundColor: "#1e293b", color: "#cbd5e1", border: "1px solid #334155", borderRadius: "4px", cursor: "pointer", fontSize: "0.8rem" }}
          >
            <Download size={14} /> CSV
          </button>

          <a
            href="http://127.0.0.1:8000/login"
            target="_blank"
            rel="noreferrer"
            style={{ display: "flex", alignItems: "center", gap: "4px", padding: "5px 10px", backgroundColor: "#ea580c", color: "#fff", textDecoration: "none", borderRadius: "4px", fontSize: "0.8rem", fontWeight: 600 }}
          >
            <LogIn size={14} /> Zerodha Login
          </a>
        </div>
      </div>

      {/* Main Layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 350px", gap: "12px" }}>
        <div>
          <div ref={chartContainerRef} style={{ width: "100%", borderRadius: "8px", overflow: "hidden", border: "1px solid #1e293b" }} />

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px", marginTop: "12px" }}>
            <div style={{ backgroundColor: "#111622", padding: "12px", borderRadius: "8px", border: "1px solid #1e293b" }}>
              <h3 style={{ margin: "0 0 8px 0", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.95rem" }}>
                <Bell size={16} color="#f59e0b" /> Multi-Pattern Scanner ({patterns.length})
              </h3>
              {patterns.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  {patterns.map((p, i) => (
                    <div
                      key={i}
                      onClick={() => selectPatternOverlay(i)}
                      style={{
                        padding: "6px 8px",
                        borderRadius: "4px",
                        backgroundColor: selectedIdx === i ? "#1e293b" : "#0f172a",
                        border: selectedIdx === i ? "1px solid #f59e0b" : "1px solid transparent",
                        cursor: "pointer",
                        fontSize: "0.85rem",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <strong style={{ color: p.bias === "BULLISH" ? "#4ade80" : "#f87171" }}>{p.name}</strong>
                        <span>Level: <strong>{p.level}</strong></span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: p.breakout ? "#fbbf24" : "#94a3b8" }}>
                        {p.breakout ? "⚡ BREAKOUT ACTIVE" : "Forming structure"}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ margin: 0, color: "#64748b", fontSize: "0.85rem" }}>Scanning for H&S, Double Tops/Bottoms & Triangles...</p>
              )}
            </div>

            <div style={{ backgroundColor: "#111622", padding: "12px", borderRadius: "8px", border: "1px solid #1e293b" }}>
              <h3 style={{ margin: "0 0 8px 0", display: "flex", alignItems: "center", gap: "6px", fontSize: "0.95rem" }}>
                <TrendingUp size={16} color="#38bdf8" /> Orderflow & Expected Move
              </h3>
              <div style={{ fontSize: "0.85rem", display: "flex", flexDirection: "column", gap: "6px" }}>
                <div>Session Volume POC: <strong style={{ color: "#c084fc" }}>{poc || "Calculating..."}</strong></div>
                {expectedMove ? (
                  <>
                    <div>EM Upper Band: <strong style={{ color: "#4ade80" }}>{expectedMove.upper_band}</strong></div>
                    <div>EM Lower Band: <strong style={{ color: "#f87171" }}>{expectedMove.lower_band}</strong></div>
                    <div>ATM Straddle: <strong>±{expectedMove.straddle} pts</strong></div>
                  </>
                ) : (
                  <div style={{ color: "#64748b" }}>Awaiting live ATM CE/PE ticks (9:15 AM IST)...</div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: AI Copilot + One-Click Kite Order Ticket */}
        <div style={{ display: "flex", flexDirection: "column", gap: "12px", height: "650px" }}>
          {/* AI Chat */}
          <div style={{ flex: 1, backgroundColor: "#111622", borderRadius: "8px", border: "1px solid #1e293b", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "10px 12px", borderBottom: "1px solid #1e293b", display: "flex", alignItems: "center", gap: "8px", fontWeight: 600, fontSize: "0.95rem" }}>
              <Bot size={18} color="#38bdf8" /> AI Setup Copilot
            </div>

            <div style={{ flex: 1, overflowY: "auto", padding: "10px", display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.82rem" }}>
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  style={{
                    alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                    backgroundColor: m.role === "user" ? "#2563eb" : "#1e293b",
                    padding: "8px 10px",
                    borderRadius: "6px",
                    maxWidth: "92%",
                    whiteSpace: "pre-line",
                    lineHeight: 1.4,
                  }}
                >
                  {m.text}
                </div>
              ))}
              {loadingAi && <div style={{ color: "#64748b", fontSize: "0.8rem" }}>Analyzing live chart telemetry...</div>}
            </div>

            <form onSubmit={sendCopilotQuery} style={{ padding: "8px", borderTop: "1px solid #1e293b", display: "flex", gap: "6px" }}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask AI for setup & strike..."
                style={{ flex: 1, backgroundColor: "#0b0e14", border: "1px solid #334155", borderRadius: "4px", padding: "7px", color: "#fff", fontSize: "0.82rem" }}
              />
              <button type="submit" style={{ backgroundColor: "#2563eb", color: "#fff", border: "none", borderRadius: "4px", padding: "0 10px", cursor: "pointer" }}>
                <Send size={14} />
              </button>
            </form>
          </div>

          {/* One-Click Kite Execution Ticket */}
          <div style={{ backgroundColor: "#111622", borderRadius: "8px", border: "1px solid #334155", padding: "12px", fontSize: "0.82rem" }}>
            <div style={{ fontWeight: 600, marginBottom: "8px", color: "#f8fafc", display: "flex", justifyContent: "space-between" }}>
              <span>⚡ Quick Kite Order (MIS)</span>
              <span style={{ color: "#94a3b8" }}>1 Lot = 65 Qty</span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <input
                type="text"
                value={ticket.tradingsymbol}
                onChange={(e) => setTicket({ ...ticket, tradingsymbol: e.target.value })}
                placeholder="NFO Symbol (e.g. NIFTY26DEC25800CE)"
                style={{ backgroundColor: "#0b0e14", border: "1px solid #334155", borderRadius: "4px", padding: "6px 8px", color: "#38bdf8", fontWeight: 600 }}
              />

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                <select
                  value={ticket.transaction_type}
                  onChange={(e) => setTicket({ ...ticket, transaction_type: e.target.value })}
                  style={{ backgroundColor: "#0b0e14", border: "1px solid #334155", borderRadius: "4px", padding: "6px", color: "#fff" }}
                >
                  <option value="BUY">BUY</option>
                  <option value="SELL">SELL</option>
                </select>

                <input
                  type="number"
                  min="1"
                  max="50"
                  value={ticket.lots}
                  onChange={(e) => setTicket({ ...ticket, lots: e.target.value })}
                  placeholder="Lots"
                  style={{ backgroundColor: "#0b0e14", border: "1px solid #334155", borderRadius: "4px", padding: "6px 8px", color: "#fff" }}
                />
              </div>

              <button
                onClick={executeOrder}
                style={{
                  padding: "8px",
                  backgroundColor: ticket.transaction_type === "BUY" ? "#16a34a" : "#dc2626",
                  color: "#fff",
                  border: "none",
                  borderRadius: "4px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Confirm {ticket.transaction_type} ({Number(ticket.lots) * 65} Qty)
              </button>

              {orderFeedback && (
                <div style={{ padding: "6px", borderRadius: "4px", backgroundColor: "#0f172a", color: orderFeedback.status === "Order Placed" ? "#4ade80" : "#f87171", display: "flex", alignItems: "center", gap: "6px" }}>
                  {orderFeedback.status === "Order Placed" ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
                  <span>
                    {orderFeedback.status === "Order Placed"
                      ? `Order ID: ${orderFeedback.order_id}`
                      : `${orderFeedback.status}: ${orderFeedback.detail || ""}`}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
