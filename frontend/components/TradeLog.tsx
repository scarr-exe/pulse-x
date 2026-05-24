"use client";

import { useState, useEffect, useCallback } from "react";
import { ethers } from "ethers";
import { fetchTradeHistory, getVaultContract, TradeEvent } from "../lib/contracts";

export function TradeLog({ provider }: { provider: ethers.Provider | null }) {
  const [events, setEvents] = useState<TradeEvent[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!provider) return;
    const history = await fetchTradeHistory(provider);
    setEvents(history);
    setLoading(false);
  }, [provider]);

  useEffect(() => {
    load();
  }, [load]);

  // Live listener — append new events as they arrive
  useEffect(() => {
    if (!provider || !process.env.NEXT_PUBLIC_VAULT_ADDRESS) return;
    try {
      const vault = getVaultContract(provider);

      const onExecuted = (...args: any[]) => {
        const e = args[args.length - 1]; // event object is last arg
        const pnlRaw: bigint = e.args?.pnl ?? BigInt(0);
        const zero = BigInt(0);
        const pnlAbs = Number(ethers.formatUnits(pnlRaw < zero ? -pnlRaw : pnlRaw, 6));
        const pnlSigned = pnlRaw < zero ? -pnlAbs : pnlAbs;

        const newEvent: TradeEvent = {
          type: "executed",
          market: e.args?.market ?? "",
          amountIn: Number(ethers.formatUnits(e.args?.amountIn ?? 0, 6)).toFixed(2),
          amountOut: Number(ethers.formatUnits(e.args?.amountOut ?? 0, 6)).toFixed(2),
          pnl: (pnlSigned >= 0 ? "+" : "") + pnlSigned.toFixed(2),
          pnlSign: pnlSigned > 0 ? "positive" : pnlSigned < 0 ? "negative" : "neutral",
          blockNumber: e.blockNumber ?? 0,
          txHash: e.transactionHash ?? "",
        };
        setEvents((prev) => [newEvent, ...prev].slice(0, 50));
      };

      const onFailed = (...args: any[]) => {
        const e = args[args.length - 1];
        const newEvent: TradeEvent = {
          type: "failed",
          market: e.args?.market ?? "",
          reason: e.args?.reason ?? "unknown",
          blockNumber: e.blockNumber ?? 0,
          txHash: e.transactionHash ?? "",
        };
        setEvents((prev) => [newEvent, ...prev].slice(0, 50));
      };

      vault.on("StrategyExecuted", onExecuted);
      vault.on("StrategyFailed", onFailed);

      return () => {
        vault.off("StrategyExecuted", onExecuted);
        vault.off("StrategyFailed", onFailed);
      };
    } catch {
      return;
    }
  }, [provider]);

  return (
    <div className="panel-full" style={{ borderTop: "1px solid var(--border)" }}>
      <div className="section-header">Trade Log</div>

      {loading && (
        <div style={{ color: "var(--ink-dim)", fontSize: 10, letterSpacing: "0.1em" }}>
          Loading events...
        </div>
      )}

      {!loading && events.length === 0 && (
        <div style={{ color: "var(--ink-dim)", fontSize: 11, paddingTop: 8 }}>
          No strategy executions yet. The relayer will populate this log when trades are submitted.
        </div>
      )}

      {events.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "auto auto 1fr auto auto", gap: "0 24px", alignItems: "center" }}>
          {/* Header */}
          {["Block", "Type", "Market", "In / Out", "PnL"].map((h) => (
            <div
              key={h}
              style={{
                fontSize: 9,
                letterSpacing: "0.16em",
                textTransform: "uppercase",
                color: "var(--ink-dim)",
                paddingBottom: 10,
                borderBottom: "1px solid var(--border)",
                fontFamily: "var(--font-display)",
                fontWeight: 700,
              }}
            >
              {h}
            </div>
          ))}

          {events.map((ev, i) => (
            <TradeRow key={`${ev.txHash}-${i}`} event={ev} />
          ))}
        </div>
      )}
    </div>
  );
}

function TradeRow({ event: ev }: { event: TradeEvent }) {
  const rowStyle = {
    fontSize: 11,
    padding: "8px 0",
    borderBottom: "1px solid var(--border)",
    color: "var(--ink-mid)",
  };

  return (
    <>
      <div style={rowStyle}>
        <a
          href={`https://www.oklink.com/xlayer-test/tx/${ev.txHash}`}
          target="_blank"
          rel="noreferrer"
          style={{ color: "var(--ink-dim)", textDecoration: "none" }}
        >
          {ev.blockNumber}
        </a>
      </div>
      <div style={rowStyle}>
        {ev.type === "executed" ? (
          <span style={{ color: "var(--positive)", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            ▪ Exec
          </span>
        ) : (
          <span style={{ color: "var(--danger)", fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase" }}>
            ▪ Failed
          </span>
        )}
      </div>
      <div style={{ ...rowStyle, color: "var(--ink-dim)", fontFamily: "var(--font-mono)", fontSize: 10 }}>
        {ev.market.slice(0, 6)}...{ev.market.slice(-4)}
      </div>
      <div style={rowStyle}>
        {ev.type === "executed"
          ? `${ev.amountIn} → ${ev.amountOut} mUSDC`
          : ev.reason ?? "—"}
      </div>
      <div style={{
        ...rowStyle,
        color: ev.pnlSign === "positive"
          ? "var(--positive)"
          : ev.pnlSign === "negative"
          ? "var(--danger)"
          : "var(--ink-dim)",
        fontWeight: 600,
      }}>
        {ev.type === "executed" ? `${ev.pnl} USDC` : "—"}
      </div>
    </>
  )
}
