"use client";

import { useState, useEffect, useCallback } from "react";
import { ethers } from "ethers";
import { useWallet } from "../lib/wallet-context";
import { ConnectButton } from "../components/ConnectButton";
import { DepositWithdrawPanel } from "../components/DepositWithdrawPanel";
import { TradeLog } from "../components/TradeLog";
import {
  fetchVaultStats,
  fetchUserPosition,
  VaultStats,
  UserPosition,
} from "../lib/contracts";
import {
  getSimSignals,
  getSimScore,
  SimSignal,
} from "../lib/vault";

// ─── Sub-components ──────────────────────────────────────────────────────────

function DataRow({
  label,
  value,
  variant,
}: {
  label: string;
  value: string;
  variant?: "positive" | "negative" | "signal" | "dim";
}) {
  return (
    <div className="data-row">
      <span className="data-label">{label}</span>
      <span className="data-dots" />
      <span className={`data-value ${variant ?? ""}`}>{value}</span>
    </div>
  );
}

function SignalRow({ signal }: { signal: SimSignal }) {
  const display =
    signal.unit === "$"
      ? `$${signal.value.toLocaleString()}`
      : `${signal.value}${signal.unit}`;
  return (
    <div className={`signal-row ${signal.triggered ? "triggered" : ""}`}>
      <span className="signal-name">{signal.label}</span>
      <span className="signal-value">{display}</span>
      <span className={`signal-glyph ${signal.triggered ? "triggered" : ""}`}>
        {signal.triggered ? "▪" : "○"}
      </span>
    </div>
  );
}

function ScoreDisplay({ score }: { score: number }) {
  const isBuy = score >= 60;
  return (
    <div className="score-section">
      <div className="score-label">Consensus Score</div>
      <div className="score-current">{score}</div>
      <div className="score-bar-track" style={{ marginTop: 12 }}>
        <div className="score-bar-fill" style={{ width: `${Math.min(score, 100)}%` }} />
        <div className="score-threshold" style={{ left: "60%" }} />
      </div>
      <div className="score-numbers">
        <span>0</span>
        <span style={{ color: "var(--ink-mid)" }}>threshold: 60</span>
        <span>100</span>
      </div>
      <div className={`score-action ${isBuy ? "buy" : "hold"}`}>
        {isBuy ? "▪ SIGNAL: BUY" : "▪ SIGNAL: HOLD"}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const { address, provider, isCorrectChain } = useWallet();

  const [mode, setMode] = useState<"live" | "sim">("sim");
  const [tick, setTick] = useState(0);
  const [signals, setSignals] = useState<SimSignal[]>([]);
  const [score, setScore] = useState(0);
  const [vaultStats, setVaultStats] = useState<VaultStats | null>(null);
  const [userPosition, setUserPosition] = useState<UserPosition | null>(null);
  const [time, setTime] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  // Read-only fallback provider for live mode
  const readProvider = provider ?? new ethers.JsonRpcProvider(
    process.env.NEXT_PUBLIC_XLAYER_RPC ?? "https://testrpc.xlayer.tech"
  );

  // Clock
  useEffect(() => {
    const update = () =>
      setTime(new Date().toISOString().replace("T", " ").slice(0, 19));
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, []);

  // Sim tick
  useEffect(() => {
    if (mode !== "sim") return;
    const id = setInterval(() => setTick((t) => t + 1), 1200);
    return () => clearInterval(id);
  }, [mode]);

  useEffect(() => {
    if (mode !== "sim") return;
    const s = getSimSignals(tick);
    setSignals(s);
    setScore(getSimScore(s));
  }, [tick, mode]);

  // Live vault stats
  const loadStats = useCallback(async () => {
    const stats = await fetchVaultStats(readProvider);
    if (stats) setVaultStats(stats);
  }, [refreshKey]);

  useEffect(() => {
    loadStats();
    const id = setInterval(loadStats, 8000);
    return () => clearInterval(id);
  }, [loadStats]);

  // User position (only when wallet connected + correct chain)
  useEffect(() => {
    if (!provider || !address || !isCorrectChain || !vaultStats?.assetAddress) return;
    fetchUserPosition(provider, address, vaultStats.assetAddress).then(setUserPosition);
    const id = setInterval(
      () => fetchUserPosition(provider, address, vaultStats.assetAddress).then(setUserPosition),
      6000
    );
    return () => clearInterval(id);
  }, [provider, address, isCorrectChain, vaultStats?.assetAddress, refreshKey]);

  const onTxSuccess = () => setRefreshKey((k) => k + 1);
  const isPaused = vaultStats?.paused ?? false;
  const hasVaultAddress = !!process.env.NEXT_PUBLIC_VAULT_ADDRESS;

  return (
    <div className="shell">
      {/* ─── Top Bar ──────────────────────────────────────────── */}
      <header className="topbar">
        <div className="topbar-logo">
          SSP<span>.</span>
        </div>
        <div className="topbar-right">
          <span className="topbar-item" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span className={`status-dot ${isPaused ? "paused" : ""}`} style={{ width: 6, height: 6, display: "inline-block" }} />
            {isPaused ? "Paused" : "XLayer Testnet"}
          </span>
          <ConnectButton />
        </div>
      </header>

      {/* ─── Body ─────────────────────────────────────────────── */}
      <main style={{ padding: "32px", maxWidth: 1400, margin: "0 auto", width: "100%" }}>

        {/* Mode Toggle */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 28 }}>
          <div className="mode-toggle" style={{ marginBottom: 0 }}>
            <button className={`mode-btn ${mode === "sim" ? "active" : ""}`} onClick={() => setMode("sim")}>
              Sim Mode
            </button>
            <button className={`mode-btn ${mode === "live" ? "active" : ""}`} onClick={() => setMode("live")}>
              Live
            </button>
          </div>
          {mode === "sim" && (
            <span style={{ fontSize: 10, color: "var(--ink-dim)", letterSpacing: "0.08em" }}>
              Simulated signals — switch to Live for on-chain data
            </span>
          )}
        </div>

        {/* ─── Main Grid ──────────────────────────────────────── */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1px", background: "var(--border)" }}>

          {/* Panel 1: Vault Stats */}
          <div className="panel" style={{ background: "var(--bg)" }}>
            <div className="section-header">Vault</div>

            {!hasVaultAddress ? (
              <div style={{ color: "var(--ink-dim)", fontSize: 11, paddingTop: 8, lineHeight: 1.8 }}>
                <span style={{ color: "var(--danger)", fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase" }}>
                  ▪ Not configured
                </span>
                <br />
                Set NEXT_PUBLIC_VAULT_ADDRESS in .env.local
                <br />
                then redeploy to connect live vault data.
              </div>
            ) : mode === "sim" ? (
              <>
                <div className="hero-unit">Total Value Locked</div>
                <div className="hero-value">5,000.00</div>
                <div className="hero-unit" style={{ marginBottom: 24 }}>mUSDC</div>
                <DataRow label="Total Shares" value="5,000.0000" />
                <DataRow label="Cumulative ROI" value="+384.00 USDC" variant="positive" />
                <DataRow label="Executions" value="12" />
                <DataRow label="Max Allocation" value="20%" />
                <DataRow label="Status" value="▪ ACTIVE" variant="signal" />
                <DataRow label="Relayer" value="0xdemo...1234" variant="dim" />
              </>
            ) : vaultStats ? (
              <>
                <div className="hero-unit">Total Value Locked</div>
                <div className="hero-value">{vaultStats.tvl}</div>
                <div className="hero-unit" style={{ marginBottom: 24 }}>mUSDC</div>
                <DataRow label="Total Shares" value={vaultStats.totalShares} />
                <DataRow
                  label="Cumulative ROI"
                  value={`${vaultStats.cumulativeRoi} USDC`}
                  variant={vaultStats.roiSign === "positive" ? "positive" : vaultStats.roiSign === "negative" ? "negative" : undefined}
                />
                <DataRow label="Executions" value={String(vaultStats.executionCount)} />
                <DataRow label="Max Allocation" value={`${vaultStats.maxAllocationPct}%`} />
                <DataRow
                  label="Status"
                  value={vaultStats.paused ? "▪ PAUSED" : "▪ ACTIVE"}
                  variant={vaultStats.paused ? "negative" : "signal"}
                />
                <DataRow
                  label="Relayer"
                  value={`${vaultStats.relayer.slice(0, 6)}...${vaultStats.relayer.slice(-4)}`}
                  variant="dim"
                />
              </>
            ) : (
              <div style={{ color: "var(--ink-dim)", fontSize: 10, letterSpacing: "0.1em", paddingTop: 16 }}>
                Fetching...
              </div>
            )}

            {/* User position — shown when wallet connected */}
            {address && isCorrectChain && userPosition && (
              <div style={{ marginTop: 24, paddingTop: 20, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 9, letterSpacing: "0.16em", textTransform: "uppercase", color: "var(--ink-dim)", marginBottom: 14, fontFamily: "var(--font-display)", fontWeight: 700 }}>
                  Your Position
                </div>
                <DataRow label="Shares Held" value={userPosition.sharesFormatted} variant="signal" />
                <DataRow label="Current Value" value={`${userPosition.usdcValueFormatted} mUSDC`} variant="positive" />
                <DataRow label="Wallet Balance" value={`${userPosition.usdcBalanceFormatted} mUSDC`} />
              </div>
            )}
          </div>

          {/* Panel 2: Signal Evaluator */}
          <div className="panel" style={{ background: "var(--bg)" }}>
            <div className="section-header">Signal Evaluator</div>
            {mode === "sim" ? (
              <>
                {signals.map((s) => <SignalRow key={s.id} signal={s} />)}
                <ScoreDisplay score={score} />
              </>
            ) : (
              <div style={{ color: "var(--ink-dim)", fontSize: 11, paddingTop: 8, lineHeight: 1.8 }}>
                <div style={{ marginBottom: 12, fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--ink-mid)" }}>
                  Relayer-driven
                </div>
                Signal data is produced by the backend relayer.
                Run <span style={{ color: "var(--signal)" }}>npm run dev</span> in{" "}
                <span style={{ color: "var(--ink)" }}>backend/</span> to start polling.
                <br /><br />
                Switch to <span style={{ color: "var(--signal)" }}>Sim Mode</span> to preview the signal engine.
              </div>
            )}
          </div>

          {/* Panel 3: Deposit / Withdraw — full width */}
          <div style={{ gridColumn: "1 / -1", background: "var(--bg)", borderTop: "1px solid var(--border)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1px", background: "var(--border)" }}>
              <DepositWithdrawPanel
                assetAddress={vaultStats?.assetAddress ?? null}
                onSuccess={onTxSuccess}
              />
              {/* How it works */}
              <div className="panel" style={{ background: "var(--bg)" }}>
                <div className="section-header">How It Works</div>
                {[
                  ["01", "Connect", "Connect your MetaMask wallet and switch to XLayer Testnet (Chain 195)."],
                  ["02", "Get mUSDC", "Mint test USDC from the MockUSDC contract or get it from the deployer wallet."],
                  ["03", "Deposit", "Approve and deposit mUSDC. You receive ERC4626 vault shares in return."],
                  ["04", "Strategy runs", "The relayer evaluates sports signals every 5 seconds and deploys capital when the consensus score hits 60+."],
                  ["05", "Withdraw", "Redeem your shares at any time for their current mUSDC value — profit or loss included."],
                ].map(([num, title, desc]) => (
                  <div key={num} style={{ display: "flex", gap: 16, padding: "10px 0", borderBottom: "1px solid var(--border)" }}>
                    <span style={{ fontSize: 10, color: "var(--signal)", fontFamily: "var(--font-display)", fontWeight: 700, flexShrink: 0, paddingTop: 1 }}>
                      {num}
                    </span>
                    <div>
                      <div style={{ fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--ink)", marginBottom: 3 }}>
                        {title}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--ink-dim)", lineHeight: 1.6 }}>{desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Panel 4: Trade Log — full width */}
          <div style={{ gridColumn: "1 / -1", background: "var(--bg)" }}>
            <TradeLog provider={hasVaultAddress ? readProvider : null} />
          </div>

          {/* Panel 5: System info */}
          <div style={{ gridColumn: "1 / -1", background: "var(--bg)", borderTop: "1px solid var(--border)" }}>
            <div className="panel">
              <div className="section-header">System</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "1px", background: "var(--border)" }}>
                {[
                  { label: "Contracts", items: ["StrategyVault.sol", "MockUSDC.sol", "MockPredictionMarket.sol", "ERC4626 (OZ v5)"] },
                  { label: "Backend", items: ["relayer.ts", "signalProcessor.ts", "O(1) Map lookups", "Exponential backoff"] },
                  { label: "Network", items: ["XLayer Testnet", "Chain ID: 195", "testrpc.xlayer.tech", "Native gas: OKB"] },
                  { label: "Deploy", items: ["Vercel (frontend/)", "Hardhat 2.x", "Next.js 14", "No private key leaks"] },
                ].map((col) => (
                  <div key={col.label} style={{ background: "var(--bg)", padding: "20px 24px" }}>
                    <div style={{ fontSize: 9, letterSpacing: "0.18em", textTransform: "uppercase", color: "var(--ink-dim)", marginBottom: 14, fontFamily: "var(--font-display)", fontWeight: 700 }}>
                      {col.label}
                    </div>
                    {col.items.map((item) => (
                      <div key={item} style={{ fontSize: 11, color: "var(--ink-mid)", padding: "4px 0", borderBottom: "1px solid var(--border)" }}>
                        {item}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>

        </div>
      </main>

      {/* ─── Footer ──────────────────────────────────────────── */}
      <footer className="footer">
        <span>Sports Strategy Protocol — XLayer Hackathon Build</span>
        <span style={{ fontVariantNumeric: "tabular-nums" }}>{time}</span>
      </footer>
    </div>
  );
}
